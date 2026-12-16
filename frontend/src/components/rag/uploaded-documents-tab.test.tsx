import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UploadedDocumentsTab } from "./uploaded-documents-tab";
import { apiClient } from "@/lib/api-client";
import { saveBlob } from "@/lib/file-access";
import { formatDate } from "@/lib/utils";
import { useOrgStore } from "@/stores";
import type { KBDocument, KnowledgeBase } from "@/types";
import { toast } from "sonner";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({
  apiClient: { get: vi.fn(), raw: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  ApiError: class ApiError extends Error {},
}));
vi.mock("@/lib/file-access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/file-access")>()),
  saveBlob: vi.fn(),
}));
vi.mock("@/components/kb/file-viewer", () => ({
  SnapshotViewer: ({
    kbId,
    doc,
    onClose,
  }: {
    kbId: string;
    doc: { id: string };
    onClose: () => void;
  }) => (
    <div data-testid="viewer">
      <span>{`${kbId}:${doc.id}`}</span>
      <button onClick={onClose}>close-viewer</button>
    </div>
  ),
}));
vi.mock("@/components/kb/parse-preview-dialog", () => ({
  DocumentPreviewDialog: ({
    kbId,
    document,
    onClose,
  }: {
    kbId: string;
    document: { id: string };
    onClose: () => void;
  }) => (
    <div data-testid="viewer">
      <span>{`${kbId}:${document.id}`}</span>
      <button onClick={onClose}>close-viewer</button>
    </div>
  ),
}));
// Key-returning translator: assertions name message keys, not English copy.
vi.mock("next-intl", async () => ({
  useTranslations: (await import("@/test-utils/intl")).keyTranslations((ns, key) => `${ns}.${key}`),
  useLocale: () => "en",
}));

const ORG = "org-1";

function upload(overrides: Partial<KBDocument> & Pick<KBDocument, "id">): KBDocument {
  return {
    collection_name: "col-a",
    filename: "report.pdf",
    filetype: "application/pdf",
    filesize: 2048,
    status: "completed",
    error_message: null,
    vector_document_id: null,
    chunk_count: 3,
    has_file: true,
    created_at: "2026-11-01T00:00:00Z",
    completed_at: null,
    parser: null,
    image_description_model: null,
    embedding_model: null,
    was_overridden: false,
    organizational_unit: null,
    ...overrides,
  } as KBDocument;
}

function kb(id: string, collection: string): KnowledgeBase {
  return { id, name: `KB ${id}`, collection_name: collection } as unknown as KnowledgeBase;
}

let kbs: KnowledgeBase[];
let pages: Record<number, { items: KBDocument[]; total: number }>;

function setup(listFails = false) {
  vi.mocked(apiClient.get).mockImplementation(async (url: string) => {
    if (listFails && url.startsWith("/rag/documents")) throw new Error("502");
    if (url.startsWith("/kb?")) return { items: kbs };
    if (url.startsWith("/kb")) return { items: kbs };
    if (url.startsWith("/rag/documents")) {
      const skip = Number(new URL(url, "http://x").searchParams.get("skip") ?? 0);
      return pages[skip];
    }
    throw new Error(`unexpected ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<UploadedDocumentsTab />, { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
  useOrgStore.setState({ activeOrgId: ORG });
  kbs = [kb("kb-1", "col-a")];
  pages = {};
});

describe("UploadedDocumentsTab", () => {
  it("shows one row per upload, even when two files share a name", async () => {
    pages[0] = {
      items: [upload({ id: "u1" }), upload({ id: "u2" })],
      total: 2,
    };
    setup();
    // Two rows with the same filename, not merged by name: each keeps its own
    // download and chunk actions, so there are two of each.
    await screen.findAllByText("report.pdf");
    expect(screen.getAllByRole("button", { name: "pages.kb.downloadFile" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /uploadedDocsViewChunks/ })).toHaveLength(2);
  });

  it("offers a download only when the original was kept", async () => {
    pages[0] = {
      items: [upload({ id: "kept" }), upload({ id: "gone", has_file: false, filename: "x.md" })],
      total: 2,
    };
    setup();
    await screen.findByText("x.md");
    const [, kept, gone] = screen.getAllByRole("row") as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(kept).getByRole("button", { name: "pages.kb.downloadFile" })).toBeTruthy();
    expect(within(gone).queryByRole("button", { name: "pages.kb.downloadFile" })).toBeNull();
    expect(within(gone).getByText("pages.kb.uploadedDocsNoOriginal")).toBeTruthy();
  });

  it("downloads the original of a kept upload through the org-scoped route", async () => {
    const blob = new Blob(["bytes"]);
    vi.mocked(apiClient.raw).mockResolvedValue({ blob: async () => blob } as unknown as Response);
    pages[0] = { items: [upload({ id: "u1" })], total: 1 };
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "pages.kb.downloadFile" }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalled());
    expect(apiClient.raw).toHaveBeenCalledWith("/rag/documents/u1/download");
    expect(vi.mocked(saveBlob).mock.calls[0]?.[1]).toBe("report.pdf");
  });

  it("opens chunk details for the one base a collection belongs to", async () => {
    pages[0] = { items: [upload({ id: "u1" })], total: 1 };
    setup();
    await userEvent.click(await screen.findByRole("button", { name: /uploadedDocsViewChunks/ }));
    expect(screen.getByText("kb-1:u1")).toBeTruthy();
  });

  it("closes the chunk viewer", async () => {
    pages[0] = { items: [upload({ id: "u1" })], total: 1 };
    setup();
    await userEvent.click(await screen.findByRole("button", { name: /uploadedDocsViewChunks/ }));
    await userEvent.click(screen.getByRole("button", { name: "close-viewer" }));
    expect(screen.queryByTestId("viewer")).toBeNull();
  });

  it("omits the size for an upload that recorded none", async () => {
    pages[0] = { items: [upload({ id: "u1", filesize: null })], total: 1 };
    setup();
    expect(await screen.findByText("application/pdf")).toBeTruthy();
    expect(screen.queryByText(/·/)).toBeNull();
  });

  it("says it is loading while the next page is fetched", async () => {
    let release: (value: unknown) => void = () => undefined;
    pages[0] = { items: [upload({ id: "u1" })], total: 2 };
    setup();
    await screen.findByText("report.pdf");
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      url.startsWith("/rag/documents?skip=1")
        ? new Promise((resolve) => (release = resolve))
        : Promise.resolve(pages[0]),
    );
    await userEvent.click(screen.getByRole("button", { name: "pages.kb.loadMore" }));
    expect(await screen.findByRole("button", { name: "pages.kb.loading" })).toBeTruthy();
    release({ items: [upload({ id: "u2", filename: "second.pdf" })], total: 2 });
    expect(await screen.findByText("second.pdf")).toBeTruthy();
  });

  it("does not guess a base when two bases share a collection", async () => {
    kbs = [kb("kb-1", "col-a"), kb("kb-2", "col-a")];
    pages[0] = { items: [upload({ id: "u1" })], total: 1 };
    setup();
    expect(await screen.findByText("pages.kb.uploadedDocsChunksUnavailable")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /uploadedDocsViewChunks/ })).toBeNull();
  });

  it("pages by the server total until every upload is loaded", async () => {
    pages[0] = { items: [upload({ id: "u1" })], total: 2 };
    pages[1] = { items: [upload({ id: "u2", filename: "second.pdf" })], total: 2 };
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "pages.kb.loadMore" }));
    expect(await screen.findByText("second.pdf")).toBeTruthy();
    expect(apiClient.get).toHaveBeenCalledWith("/rag/documents?skip=1&limit=50");
    expect(screen.queryByRole("button", { name: "pages.kb.loadMore" })).toBeNull();
  });

  it("keys the list on the organization, so a switch starts a new list", async () => {
    pages[0] = { items: [upload({ id: "u1" })], total: 1 };
    setup();
    await screen.findByText("report.pdf");
    vi.mocked(apiClient.get).mockClear();
    useOrgStore.setState({ activeOrgId: "org-2" });
    await waitFor(() =>
      expect(apiClient.get).toHaveBeenCalledWith("/rag/documents?skip=0&limit=50"),
    );
  });

  it("shows the empty state when the caller has no uploads", async () => {
    pages[0] = { items: [], total: 0 };
    setup();
    expect(await screen.findByText("pages.kb.uploadedDocsEmpty")).toBeTruthy();
  });

  it("shows the error state, not the empty state, when the list fails", async () => {
    setup(true);
    expect(await screen.findByText("pages.kb.uploadedDocsLoadFailed")).toBeTruthy();
    expect(screen.queryByText("pages.kb.uploadedDocsEmpty")).toBeNull();
  });

  it("shows the upload date for each row, formatted in the active locale", async () => {
    pages[0] = { items: [upload({ id: "u1", created_at: "2026-11-01T00:00:00Z" })], total: 1 };
    setup();
    const expected = formatDate("2026-11-01T00:00:00Z", "en");
    // Once in the Uploaded column, once under the name for narrow screens.
    expect(await screen.findAllByText(expected)).toHaveLength(2);
  });

  it("says the date is unavailable when the upload recorded none", async () => {
    pages[0] = { items: [upload({ id: "u1", created_at: "" })], total: 1 };
    setup();
    expect(await screen.findAllByText("pages.kb.uploadedDocsDateUnavailable")).toHaveLength(2);
  });

  it("reports a failed download, keeps the button usable, and retries", async () => {
    const blob = new Blob(["bytes"]);
    vi.mocked(apiClient.raw)
      .mockRejectedValueOnce("network down")
      .mockResolvedValueOnce({ blob: async () => blob } as unknown as Response);
    pages[0] = { items: [upload({ id: "u1" })], total: 1 };
    setup();
    const button = await screen.findByRole("button", { name: "pages.kb.downloadFile" });
    await userEvent.click(button);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("pages.kb.uploadedDocsDownloadFailed"),
    );
    expect(saveBlob).not.toHaveBeenCalled();
    expect(button).not.toBeDisabled();
    await userEvent.click(button);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(apiClient.raw).toHaveBeenCalledTimes(2);
  });

  it("retries the list from the error state", async () => {
    setup(true);
    await userEvent.click(await screen.findByRole("button", { name: "pages.kb.retry" }));
    await waitFor(() =>
      expect(
        vi
          .mocked(apiClient.get)
          .mock.calls.filter(([url]) => String(url).startsWith("/rag/documents")),
      ).toHaveLength(2),
    );
  });
});
