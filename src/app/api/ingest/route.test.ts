import { strToU8 } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ requireApiAdmin: vi.fn() }));
vi.mock("@/lib/env", () => ({ getServerEnv: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: vi.fn() }));
vi.mock("@/lib/ingest/queue", () => ({ enqueueIngestJob: vi.fn() }));

import { ApiAuthError } from "@/lib/auth/errors";
import { requireApiAdmin } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import { enqueueIngestJob } from "@/lib/ingest/queue";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

const ADMIN = { id: "0b7c2d4e-1111-4222-8333-944455556666", email: "admin@example.com", isAdmin: true };
const JOB_ID = "9a1b2c3d-1111-4222-8333-944455556666";
const PATH = "1e2d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b";

let stored: Uint8Array | null;
const remove = vi.fn();
const insert = vi.fn();

const post = (body: Record<string, unknown>) =>
  POST(new Request("http://localhost/api/ingest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  vi.mocked(requireApiAdmin).mockResolvedValue(ADMIN);
  vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: "vertex" } as never);
  stored = strToU8("Made-up returns policy.");
  remove.mockResolvedValue({ data: [], error: null });
  insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: JOB_ID }, error: null }) }) });
  vi.mocked(createSupabaseAdminClient).mockReturnValue({
    storage: {
      from: () => ({
        download: async () => (stored ? { data: new Blob([stored as Uint8Array<ArrayBuffer>]), error: null } : { data: null, error: { status: 400 } }),
        remove,
      }),
    },
    from: () => ({ insert }),
  } as never);
});

describe("POST /api/ingest", () => {
  it("creates a job for the admin and answers 202 with its id", async () => {
    const res = await post({ path: `${PATH}.txt`, fileName: "returns.txt" });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: JOB_ID });
    expect(insert).toHaveBeenCalledWith({ file_name: "returns.txt", storage_path: `${PATH}.txt`, created_by: ADMIN.id });
    expect(enqueueIngestJob).toHaveBeenCalledWith(JOB_ID);
  });

  it("keeps only the last part of a file name with folders", async () => {
    await post({ path: `${PATH}.txt`, fileName: "C:\\Users\\someone\\returns.txt" });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ file_name: "returns.txt" }));
  });

  it.each([401, 403] as const)("answers %i to non-admins, and creates no job", async (status) => {
    vi.mocked(requireApiAdmin).mockRejectedValue(new ApiAuthError(status));
    expect((await post({ path: `${PATH}.txt`, fileName: "a.txt" })).status).toBe(status);
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([
    ["a fake PDF", strToU8("not a pdf"), "pdf"],
    ["a fake DOCX", strToU8("not a docx"), "docx"],
    ["a fake PPTX", strToU8("not a pptx"), "pptx"],
    ["a TXT with NUL bytes", strToU8("made\u0000up"), "txt"],
  ])("refuses %s with 415 and deletes the upload", async (_label, bytes, ext) => {
    stored = bytes;
    const res = await post({ path: `${PATH}.${ext}`, fileName: `file.${ext}` });
    expect(res.status).toBe(415);
    expect((await res.json()).error).toBe("wrong_type");
    expect(remove).toHaveBeenCalledWith([`${PATH}.${ext}`]);
    expect(insert).not.toHaveBeenCalled();
  });

  it("refuses a name whose extension doesn't match the uploaded file", async () => {
    expect((await post({ path: `${PATH}.txt`, fileName: "renamed.pdf" })).status).toBe(415);
  });

  it.each(["../etc/passwd", `${PATH}.exe`, "not-a-uuid.txt", `folder/${PATH}.txt`])(
    "refuses the storage path %s",
    async (path) => {
      expect((await post({ path, fileName: "a.txt" })).status).toBe(400);
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it("answers 400 when the upload isn't there", async () => {
    stored = null;
    const res = await post({ path: `${PATH}.txt`, fileName: "a.txt" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("file_missing");
  });

  it("in Gemini API key mode, refuses until the file is confirmed as made up", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: "gemini-api-key" } as never);
    expect((await post({ path: `${PATH}.txt`, fileName: "a.txt" })).status).toBe(400);
    expect((await post({ path: `${PATH}.txt`, fileName: "a.txt", madeUp: true })).status).toBe(202);
  });

  it("in the demo, refuses until confirmed as made up even with Vertex AI", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: "vertex", APP_ENV: "demo" } as never);
    expect((await post({ path: `${PATH}.txt`, fileName: "a.txt" })).status).toBe(400);
    expect((await post({ path: `${PATH}.txt`, fileName: "a.txt", madeUp: true })).status).toBe(202);
  });
});
