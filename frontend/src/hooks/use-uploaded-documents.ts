"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";
import { listUploadedDocuments } from "@/lib/rag-api";
import { useTenantId } from "@/hooks/use-organizations";
import type { KnowledgeBase, KnowledgeBaseList } from "@/types";

export const UPLOADS_PAGE_SIZE = 50;

/**
 * Every upload the caller can read, paged by the server's `total`.
 *
 * Keyed on the organization, so switching org starts a new list rather than
 * showing the previous tenant's file names until a refetch lands. The next page is
 * requested only while rows came back and fewer than `total` are loaded: an empty
 * page with a larger total would otherwise loop forever.
 */
export function useUploadedDocuments() {
  const orgId = useTenantId();
  const query = useInfiniteQuery({
    queryKey: qk.rag.uploadedDocuments(orgId),
    queryFn: ({ pageParam }) =>
      listUploadedDocuments({ skip: pageParam, limit: UPLOADS_PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((count, page) => count + page.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? loaded : undefined;
    },
    enabled: orgId !== null,
    retry: false,
  });

  return {
    items: query.data?.pages.flatMap((page) => page.items) ?? [],
    total: query.data?.pages[0]?.total ?? null,
    isLoading: query.isLoading,
    error: query.error,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    loadMore: () => void query.fetchNextPage(),
    refetch: () => void query.refetch(),
  };
}

/**
 * The knowledge base a collection belongs to - or null when that is not certain.
 *
 * An upload carries its collection, not its base's id, and the chunk details need
 * the id. Two bases on one collection would make any answer a guess, so a
 * collection with no unique base gets null and the row says the details are
 * unavailable.
 */
export function useKnowledgeBaseForCollection(): (
  collection: string,
) => KnowledgeBase | null {
  const { data: bases = [] } = useQuery({
    queryKey: qk.kb.list(),
    queryFn: async () => (await apiClient.get<KnowledgeBaseList>("/kb")).items,
    retry: false,
  });
  return (collection) => {
    const matches = bases.filter((kb) => kb.collection_name === collection);
    const only = matches.length === 1 ? matches[0] : undefined;
    return only ?? null;
  };
}
