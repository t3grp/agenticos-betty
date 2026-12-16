"use client";

import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { SnapshotViewer } from "@/components/kb/file-viewer";
import { DocumentPreviewDialog } from "@/components/kb/parse-preview-dialog";
import { ErrorState } from "@/components/states";
import { FileIcon } from "@/components/files/file-icon";
import { RagStatusBadge } from "@/components/rag/rag-status-badge";
import { UploadedDocumentActions } from "@/components/rag/uploaded-document-actions";
import {
  Button,
  DataTable,
  ListCard,
  ListCardEmpty,
  ListCardFootRow,
  type Column,
} from "@/components/ui";
import {
  useKnowledgeBaseForCollection,
  useUploadedDocuments,
} from "@/hooks/use-uploaded-documents";
import { formatBytes, formatDate } from "@/lib/utils";
import type { KBDocument, KnowledgeBase } from "@/types";

/**
 * Every upload across the caller's knowledge bases, one row per upload record.
 *
 * Identity is the upload's id, so two files with one name are two rows - the list
 * never merges by name. Chunks open in the per-document viewer, never as rows here.
 */
export function UploadedDocumentsTab() {
  const t = useTranslations("pages.kb");
  const locale = useLocale();
  const uploads = useUploadedDocuments();
  const kbFor = useKnowledgeBaseForCollection();
  const [viewing, setViewing] = useState<{ doc: KBDocument; kb: KnowledgeBase } | null>(null);

  const uploadedText = (doc: KBDocument) =>
    doc.created_at ? formatDate(doc.created_at, locale) : t("uploadedDocsDateUnavailable");

  const columns: Column<KBDocument>[] = [
    {
      key: "name",
      header: t("name"),
      cell: (doc) => (
        <div className="flex min-w-0 items-center gap-2">
          <FileIcon name={doc.filename} mimeType={null} className="size-4 shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-medium">{doc.filename}</p>
            <p className="text-muted-foreground truncate text-xs">
              {doc.filetype}
              {doc.filesize !== null && ` · ${formatBytes(doc.filesize)}`}
            </p>
            <p className="text-muted-foreground text-xs md:hidden">{uploadedText(doc)}</p>
          </div>
        </div>
      ),
    },
    {
      key: "uploaded",
      header: t("uploadedDocsColumnUploaded"),
      cell: (doc) => <span className="whitespace-nowrap">{uploadedText(doc)}</span>,
      hideBelow: "md",
    },
    {
      key: "collection",
      header: t("uploadedDocsColumnBase"),
      cell: (doc) => kbFor(doc.collection_name)?.name ?? doc.collection_name,
      hideBelow: "md",
    },
    {
      key: "status",
      header: t("status2"),
      cell: (doc) => <RagStatusBadge status={doc.status} message={doc.error_message} />,
    },
    {
      key: "chunks",
      header: t("uploadedDocsColumnChunks"),
      cell: (doc) => t("chunkCount", { count: doc.chunk_count }),
      hideBelow: "lg",
    },
    {
      key: "actions",
      header: "",
      cell: (doc) => (
        <UploadedDocumentActions
          doc={doc}
          kb={kbFor(doc.collection_name)}
          onOpenChunks={(d, kb) => setViewing({ doc: d, kb })}
        />
      ),
    },
  ];

  const loading = uploads.isLoading && uploads.items.length === 0;
  const counted =
    loading || uploads.total === null
      ? null
      : t("showingOfTotal", { loaded: uploads.items.length, total: uploads.total });

  return (
    <>
      <ListCard fill title={t("documents")} counted={counted} contentClassName="mb-8 p-0">
        <DataTable<KBDocument>
          columns={columns}
          rows={uploads.items}
          getRowKey={(doc) => doc.id}
          loading={loading}
          error={
            uploads.error ? (
              <ErrorState
                title={t("uploadedDocsLoadFailed")}
                description={t("listFailedDescription")}
                cta={{ label: t("retry"), onClick: () => uploads.refetch() }}
              />
            ) : undefined
          }
          empty={
            <ListCardEmpty
              icon={Upload}
              title={t("uploadedDocsEmpty")}
              description={t("uploadedDocsEmptyHint")}
            />
          }
          className="rounded-none border-0 bg-transparent"
        />
        {uploads.hasMore && (
          <ListCardFootRow className="flex justify-center">
            <Button
              variant="outline"
              size="sm"
              onClick={uploads.loadMore}
              disabled={uploads.isLoadingMore}
            >
              {uploads.isLoadingMore && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {uploads.isLoadingMore ? t("loading") : t("loadMore")}
            </Button>
          </ListCardFootRow>
        )}
      </ListCard>
      {viewing &&
        (viewing.doc.has_file === false ? (
          <SnapshotViewer kbId={viewing.kb.id} doc={viewing.doc} onClose={() => setViewing(null)} />
        ) : (
          <DocumentPreviewDialog
            kbId={viewing.kb.id}
            kbName={viewing.kb.name}
            document={viewing.doc}
            onClose={() => setViewing(null)}
            onIndexed={() => uploads.refetch()}
            mayEdit={false}
          />
        ))}
    </>
  );
}
