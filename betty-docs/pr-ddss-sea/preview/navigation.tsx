import type { AnchorHTMLAttributes } from "react";

export function useSearchParams() {
  return new URLSearchParams(window.location.search);
}
export function usePathname() {
  return window.location.pathname;
}
export function useRouter() {
  return {
    replace: (url: string) => {
      window.location.href = url;
    },
  };
}
export function Link(props: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} />;
}
