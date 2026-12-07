"use client";

import { useSearchParams } from "next/navigation";
import { Link } from "@/lib/locale-navigation";
import { parseBettyScope } from "@/lib/betty/scope";
import { dataFlowModuleHref, dataFlowModulePath } from "./data-flow-routing";

export function DataFlowModuleLink({
  route,
  className,
}: {
  route: string;
  className?: string;
}) {
  const scope = parseBettyScope(useSearchParams());
  return (
    <Link className={className} href={dataFlowModuleHref(route, scope)}>
      {dataFlowModulePath(route)}
    </Link>
  );
}
