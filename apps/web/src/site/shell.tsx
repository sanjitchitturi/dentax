import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { Main, SkipLink } from "../ui";

export function PublicShell() {
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = pathname.startsWith("/setup")
      ? "Shared-device setup | Dentax"
      : "Shared-device sign-in | Dentax";
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <SkipLink />
      <header className="glass-bar border-b border-hairline">
        <div className="mx-auto flex max-w-app flex-wrap items-center justify-between gap-2 page-x py-2">
          <a href="/" className="site-mark dentax-brand-link">
            <img
              className="dentax-mark"
              src="/dentax-192.png"
              width="36"
              height="36"
              alt=""
            />
            Dentax
          </a>
          <a href="/help" className="nav-link">
            Help
          </a>
        </div>
      </header>
      <Main>
        <Outlet />
      </Main>
    </>
  );
}
