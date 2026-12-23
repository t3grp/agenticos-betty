import { bettyModulePath } from "@/lib/betty/modules";
import { bettyScopeQuery, type BettyScope } from "@/lib/betty/scope";
import type { DataFlowView } from "./data-flow-view-ids";

export function dataFlowViewHref(pathname: string, search: string, view: DataFlowView): string {
  const params = new URLSearchParams(search);
  params.set("view", view);
  return `${pathname}?${params.toString()}`;
}

export function dataFlowModulePath(route: string): string {
  if (route === "/") return bettyModulePath("exec");
  if (route === "/jobs-to-be-done") return bettyModulePath("jtbd");
  return `/apps/betty${route}`;
}

export function dataFlowModuleHref(route: string, scope: BettyScope): string {
  return `${dataFlowModulePath(route)}?${bettyScopeQuery(scope)}`;
}
