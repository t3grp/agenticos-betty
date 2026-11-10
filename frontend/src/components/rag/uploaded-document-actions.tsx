"use client";

import { useState } from "react";
import { Download, Layers, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui";
import { downloadUploadedDocument } from "@/lib/rag-api";
import type { KBDocument, KnowledgeBase } from "@/types";

/**
 * What a row can do: download the original, and open its chunks.
 *
 * Download is offered only when the original was kept (`has_file`). Chunks need
 * the base the upload belongs to, so without a unique base the row says so rather
 * than opening the wrong one.
 */
export function UploadedDocumentActions({
  doc,
  kb,
  onOpenChunks,
}: {
  doc: KBDocument;
  kb: KnowledgeBase | null;
  onOpenChunks: (doc: KBDocument, kb: KnowledgeBase) => void;
}) {
  const t = useTranslations("pages.kb");
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadUploadedDocument(doc);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex items-center justify-end gap-1">
      {doc.has_file ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("downloadFile")}
          onClick={() => void download()}
          disabled={downloading}
        >
          {downloading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Download className="h-4 w-4" aria-hidden />
          )}
        </Button>
      ) : (
        <span className="text-muted-foreground text-xs">{t("uploadedDocsNoOriginal")}</span>
      )}
      {kb ? (
        <Button variant="ghost" size="sm" onClick={() => onOpenChunks(doc, kb)}>
          <Layers className="h-4 w-4" aria-hidden />
          {t("uploadedDocsViewChunks")}
        </Button>
      ) : (
        <span className="text-muted-foreground text-xs">{t("uploadedDocsChunksUnavailable")}</span>
      )}
    </div>
  );
}
