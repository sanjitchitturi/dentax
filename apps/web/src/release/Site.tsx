import { useEffect, useRef, useState } from "react";
import { decisions } from "@dentax/inventory/src/decisions.js";
import { sampleWorkspace } from "@dentax/inventory/src/model.js";
import { BrowserRouter, Link, useLocation } from "react-router";
import { pages } from "./content";
import "./site.css";

const ksdEntry = "practice-preview/ksd-7f4d2c1a";

const nav = [
  ["product", "Product"],
  ["features", "Features"],
  ["compare", "Compare"],
  ["pricing", "Pricing"],
  ["about", "About"],
];
const footer = [
  ["help", "Help"],
  ["security", "Security"],
  ["privacy", "Privacy"],
  ["terms", "Terms"],
  ["accessibility", "Accessibility"],
  ["changelog", "Release notes"],
];
const iconPaths = {
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "m6 6 12 12M18 6 6 18",
} as const;

function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}

export function Brand() {
  return (
    <Link to="/" viewTransition className="wordmark" aria-label="Dentax home">
      <img
        className="dentax-mark"
        src="/dentax-192.png"
        alt=""
        width="36"
        height="36"
      />
      Dentax
    </Link>
  );
}

const workflows = [
  {
    key: "buying",
    label: "Buying review",
    title: "Check before you order",
    copy: "See what another surgery can spare and which orders are due before you spend.",
  },
  {
    key: "use",
    label: "Chairside use",
    title: "Record use at the chair",
    copy: "Find the material in your surgery, select the batch and record use or waste.",
  },
  {
    key: "stock",
    label: "Stock by location",
    title: "Find the batch you need",
    copy: "See what is usable, where it is stored and what needs using first.",
  },
] as const;

function Preview() {
  const [selected, setSelected] =
    useState<(typeof workflows)[number]["key"]>("buying");
  const [sample] = useState(sampleWorkspace);
  const rows = decisions(sample).slice(0, 3);
  const view = workflows.find((item) => item.key === selected)!;
  return (
    <div className="showcase">
      <div className="preview">
        <div className="preview-top">
          <span className="sample-tag">
            <span /> Sample practice
          </span>
          <span>Alder House Dental</span>
        </div>
        <div className="preview-body">
          <div
            className="preview-switch"
            role="group"
            aria-label="Product preview"
          >
            {workflows.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={selected === item.key}
                onClick={() => setSelected(item.key)}
              >
                <span>
                  {item.key === "buying"
                    ? "Buying"
                    : item.key === "use"
                      ? "Record use"
                      : "Stock"}
                </span>
              </button>
            ))}
          </div>
          <div className="preview-content" aria-live="polite">
            <h2>{selected === "buying" ? "Decisions due" : view.label}</h2>
            {selected === "buying" ? (
              rows.map((row) => (
                <div key={row.record + row.kind} className="preview-row">
                  <div>
                    <small>{row.kind}</small>
                    <strong>{row.title}</strong>
                    <span>{row.detail}</span>
                  </div>
                  <a
                    href={"/demo?focus=" + encodeURIComponent(row.record)}
                    aria-label={row.action + " for " + row.title}
                  >
                    {row.action}
                  </a>
                </div>
              ))
            ) : (
              <div className="preview-example">
                <h3>{view.title}</h3>
                <p>{view.copy}</p>
                <a className="text-action" href={"/demo/" + view.key}>
                  Open {view.label.toLowerCase()}
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Header({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [slug]);
  return (
    <header
      className="public-header"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          menuButton.current?.focus();
        }
      }}
    >
      <div className="header-top">
        <Brand />
        <div className="header-tools">
          <Link to="/help" viewTransition>
            Help centre
          </Link>
          <a className="signin" href="/login">
            Sign in
          </a>
          <button
            ref={menuButton}
            className="menu-toggle"
            type="button"
            aria-expanded={open}
            aria-controls="public-nav"
            onClick={() => setOpen(!open)}
          >
            <Icon name={open ? "close" : "menu"} /> <span>Menu</span>
          </button>
        </div>
      </div>
      <div className="header-navigation">
        <nav id="public-nav" aria-label="Main navigation" data-open={open}>
          {nav.map(([url, label]) => (
            <Link
              key={url}
              to={"/" + url}
              viewTransition
              onClick={() => setOpen(false)}
              aria-current={slug === url ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function Site() {
  return (
    <BrowserRouter>
      <PublicPages />
    </BrowserRouter>
  );
}

function PublicPages() {
  const { pathname, hash } = useLocation();
  const headingRef = useRef<HTMLElement>(null);
  const visited = useRef(false);
  const slug = pathname.replace(/^\/|\/$/g, "");
  const customerPreview = slug === ksdEntry;
  const page = Object.hasOwn(pages, slug) ? pages[slug] : undefined;
  const [price, setPrice] = useState("");
  useEffect(() => {
    document.title = slug
      ? (customerPreview
          ? "King’s Street Dental"
          : (page?.label ?? "Page unavailable")) + " | Dentax"
      : "Dentax";
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) target.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
      if (visited.current) headingRef.current?.focus({ preventScroll: true });
    }
    visited.current = true;
  }, [customerPreview, hash, page, slug]);
  useEffect(() => {
    if (!customerPreview) return;
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.append(robots);
    return () => robots.remove();
  }, [customerPreview]);
  useEffect(() => {
    const request = new AbortController();
    fetch("/api/plan", { signal: request.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((plan) => {
        if (plan?.available && Number.isFinite(plan.amount)) {
          setPrice(
            new Intl.NumberFormat("en-GB", {
              style: "currency",
              currency: "GBP",
            }).format(plan.amount / 100),
          );
        }
      })
      .catch(() => {});
    return () => request.abort();
  }, []);
  const productPage = slug === "product" || slug === "features";
  return (
    <div className="public-site">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <Header slug={slug} />
      <main id="content" tabIndex={-1} ref={headingRef}>
        {!slug ? (
          <>
            <section className="hero">
              <div className="hero-copy">
                <p className="eyebrow">Dental inventory and purchasing</p>
                <h1>Use what you buy. Buy what you need.</h1>
                <p className="intro">
                  Track what each surgery uses and wastes. See which materials
                  cost the practice most, then use those records to plan the
                  next order.
                </p>
                <div className="site-actions">
                  <a className="solid" href={price ? "/signup" : "/demo"}>
                    {price ? "Start trial" : "Explore demo"}{" "}
                  </a>
                  <Link
                    className="text-action"
                    to={price ? "/demo" : "/product"}
                    reloadDocument={Boolean(price)}
                    viewTransition
                  >
                    {price ? "Explore demo" : "See how it works"}{" "}
                  </Link>
                </div>
              </div>
              <div className="hero-product">
                <Preview />
              </div>
            </section>
            <section className="workflow-section">
              <div className="section-heading">
                <h2>Three decisions you make every week</h2>
              </div>
              <div className="workflows">
                {workflows.map((item) => (
                  <a
                    className="workflow-card"
                    key={item.key}
                    href={"/demo/" + item.key}
                  >
                    <h3>{item.title}</h3>
                    <p>{item.copy}</p>
                    <span className="text-action">{item.label}</span>
                  </a>
                ))}
              </div>
            </section>
            <section className="stockroom-story">
              <img
                className="stockroom-image"
                src="/images/stockroom-640.jpg"
                srcSet="/images/stockroom-640.jpg 640w, /images/stockroom-1248.jpg 1248w"
                sizes="(max-width: 46rem) 92vw, (max-width: 90rem) 48vw, 700px"
                width="1248"
                height="832"
                alt="Dental consumables organised in clear stockroom bins"
                loading="lazy"
                decoding="async"
              />
              <div className="stockroom-copy">
                <h2>Where did the missing stock go?</h2>
                <p>
                  Separate what was used, moved and wasted before deciding how
                  much to order next month.
                </p>
                <Link className="text-action" to="/product" viewTransition>
                  Follow a material through Dentax
                </Link>
              </div>
            </section>
            <section className="practice-band">
              <h2>Find where a smaller order could make sense.</h2>
              <p>
                Review partial deliveries, usable batches, stock movements and
                waste from the same workspace. Start with the sample practice
                and run the jobs you do each week.
              </p>
              <Link className="text-action" to="/features" viewTransition>
                Explore the practice workflows
              </Link>
            </section>
          </>
        ) : customerPreview ? (
          <>
            <section className="page-masthead">
              <div className="page-heading">
                <p className="eyebrow">Practice preview</p>
                <h1>King’s Street Dental</h1>
                <p className="intro">
                  Explore a stocked sample practice as Dr. Kalyan. Start with
                  the stockroom and two surgeries, then review a shortage,
                  transfer a batch or record chairside use.
                </p>
                <div className="site-actions">
                  <a className="solid" href="/demo/ksd">
                    Open KSD sample practice
                  </a>
                  <a className="text-action" href="/login?practice=ksd">
                    Sign in to your live account
                  </a>
                </div>
              </div>
            </section>
            <div className="reading-layout">
              <div className="chapters">
                <section>
                  <h2>What’s ready to try</h2>
                  <p>
                    The sample includes materials, batches, a partial delivery
                    and supplier orders. Review the buying decisions, open a
                    batch and see which locations hold it, then export a sample
                    report.
                  </p>
                </section>
                <section>
                  <h2>Sample and live access</h2>
                  <p>
                    The sample opens directly and saves changes in this browser.
                    It uses fictional stock, suppliers and transactions. Use the
                    normal sign-in for live practice records.
                  </p>
                </section>
              </div>
            </div>
          </>
        ) : page ? (
          <>
            <section className="page-masthead">
              <div className="page-heading">
                <div className="breadcrumb">
                  <Link to="/" viewTransition>
                    Home
                  </Link>
                  <span aria-hidden="true">/</span>
                  <span>{page.label}</span>
                </div>
                <h1>{page.title}</h1>
                <p className="intro">{page.intro}</p>
                {(productPage || slug === "pricing") && (
                  <a
                    className="solid"
                    href={price && slug === "pricing" ? "/signup" : "/demo"}
                  >
                    {price && slug === "pricing"
                      ? "Start trial"
                      : "Explore demo"}
                  </a>
                )}
              </div>
            </section>
            {productPage && (
              <div className="page-preview">
                <Preview />
              </div>
            )}
            <div className="reading-layout">
              <div className="chapters">
                {slug === "pricing" && (
                  <p className="price-status">
                    {price
                      ? price +
                        " per month per practice location. Applicable tax is shown at checkout."
                      : "Public signup is currently closed. You can still explore the sample practice."}
                  </p>
                )}
                {page.sections.map(([title, ...paragraphs], index) => (
                  <section key={title} id={"section-" + (index + 1)}>
                    <h2>{title}</h2>
                    {paragraphs.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </section>
                ))}
                {slug === "privacy" && (
                  <p className="policy-link">
                    <a href="https://ico.org.uk/for-the-public/">
                      Information Commissioner’s Office
                    </a>
                  </p>
                )}
                {["privacy", "terms", "help", "accessibility"].includes(slug) &&
                  import.meta.env.VITE_DENTAX_OPERATOR && (
                    <section>
                      <h2>Contact</h2>
                      <p>
                        {import.meta.env.VITE_DENTAX_OPERATOR}
                        {import.meta.env.VITE_DENTAX_SUPPORT && (
                          <>
                            {" "}
                            ·{" "}
                            <a
                              href={
                                "mailto:" + import.meta.env.VITE_DENTAX_SUPPORT
                              }
                            >
                              {import.meta.env.VITE_DENTAX_SUPPORT}
                            </a>
                          </>
                        )}
                      </p>
                    </section>
                  )}
              </div>
            </div>
          </>
        ) : (
          <div className="page-heading">
            <h1>Page unavailable</h1>
            <Link className="text-action" to="/" viewTransition>
              Return to Dentax
            </Link>
          </div>
        )}
      </main>
      <footer className="public-footer">
        <div className="footer-brand">
          <Brand />
          <p>Stock and purchasing for dental practices.</p>
        </div>
        <nav aria-label="Footer">
          {footer.map(([url, label]) => (
            <Link to={"/" + url} viewTransition key={url}>
              {label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
