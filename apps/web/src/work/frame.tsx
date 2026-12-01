import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import { Dialog, EmptyState, Main, Pill, SkipLink, Type, cn } from "../ui";
import { sessionCan } from "./access";
import {
  HomeIcon,
  LockIcon,
  MoreIcon,
  OrdersIcon,
  ReceiveIcon,
  SettingsIcon,
  StockIcon,
  Mark,
} from "./icons";
import { practiceTitle, roleTitle, signedInSeesSettings } from "./labels";
import { LockScreen } from "./lock-screen";
import { OfflineStrip } from "./offline";
import { Notice } from "./fields";
import { useWork } from "./session";

export function WorkFrame() {
  const location = useLocation();
  const { status, banner, workspace, preferences, lock, clearBanner } =
    useWork();
  const onSettings = location.pathname.startsWith("/app/settings");
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (status !== "ready" || workspace === null) return;
    const locked = workspace.session.staff === null && !onSettings;
    document.title = locked
      ? "Lock | Dentax"
      : `${screenName(location.pathname)} | Dentax`;
  }, [location.pathname, onSettings, status, workspace]);

  if (status === "loading") {
    return (
      <Main className="grid min-h-dvh place-items-center page-x">
        <Type variant="body">Checking the session.</Type>
      </Main>
    );
  }
  if (status === "anonymous") return <Navigate to="/signin" replace />;
  if (status === "error" || workspace === null) {
    return (
      <Main className="grid min-h-dvh place-items-center page-x">
        <EmptyState
          title="The session did not load"
          description={banner ?? "The practice API did not respond."}
        />
      </Main>
    );
  }

  const locked = workspace.session.staff === null;
  if (locked && !onSettings) {
    return (
      <>
        <SkipLink className="no-print" />
        <Main>
          {banner ? (
            <div className="mx-auto w-full max-w-reading page-x pt-6">
              <Notice tone="alert">{banner}</Notice>
            </div>
          ) : null}
          <LockScreen />
        </Main>
      </>
    );
  }

  if (locked && onSettings) {
    return (
      <>
        <SkipLink className="no-print" />
        <Main className="min-h-dvh bg-paper">
          <div className="mx-auto grid w-full max-w-app gap-6 page-x py-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Type as="p" variant="label">
                {practiceTitle(workspace.practice)}
              </Type>
              <Pill variant="quiet" onClick={() => void lock()}>
                Back to the lock screen
              </Pill>
            </div>
            {banner ? <Notice tone="alert">{banner}</Notice> : null}
            <Outlet />
          </div>
        </Main>
      </>
    );
  }

  const staff = workspace.session.staff;
  const showSettings = staff !== null && signedInSeesSettings(staff.roleId);
  const canUse =
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "dispense");
  const canView =
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "stock.view");
  const canPurchase =
    staff !== null &&
    sessionCan(workspace.session, workspace.roles, "purchase.list");
  const title = practiceTitle(workspace.practice);
  const pictureCurrent = location.pathname === "/app";
  const usedCurrent = location.pathname.startsWith("/app/used");
  const stockCurrent = location.pathname.startsWith("/app/stock");
  const receiveCurrent = location.pathname.startsWith("/app/deliveries");
  const ordersCurrent = location.pathname.startsWith("/app/orders");

  const rail: {
    to: string;
    label: string;
    current: boolean;
    icon: ReactNode;
  }[] = [
    {
      to: "/app",
      label: "Picture",
      current: pictureCurrent,
      icon: <HomeIcon />,
    },
  ];
  if (canUse)
    rail.push({
      to: "/app/used",
      label: "Used",
      current: usedCurrent,
      icon: <StockIcon />,
    });
  if (canView) {
    rail.push({
      to: "/app/stock",
      label: "Stock",
      current: stockCurrent,
      icon: <StockIcon />,
    });
    rail.push({
      to: "/app/deliveries",
      label: "Received",
      current: receiveCurrent,
      icon: <ReceiveIcon />,
    });
  }
  if (canPurchase)
    rail.push({
      to: "/app/orders",
      label: "Ordered",
      current: ordersCurrent,
      icon: <OrdersIcon />,
    });
  if (canView) {
    rail.push({
      to: "/app/recall",
      label: "Recall",
      current: location.pathname.startsWith("/app/recall"),
      icon: <StockIcon />,
    });
    rail.push({
      to: "/app/transfers",
      label: "Transfers",
      current: location.pathname.startsWith("/app/transfers"),
      icon: <ReceiveIcon />,
    });
    rail.push({
      to: "/app/activity",
      label: "Activity",
      current: location.pathname.startsWith("/app/activity"),
      icon: <MoreIcon />,
    });
    rail.push({
      to: "/app/reports",
      label: "Reports",
      current: location.pathname.startsWith("/app/reports"),
      icon: <OrdersIcon />,
    });
  }
  if (canPurchase) {
    rail.push({
      to: "/app/invoices",
      label: "Invoices",
      current: location.pathname.startsWith("/app/invoices"),
      icon: <OrdersIcon />,
    });
  }
  if (showSettings)
    rail.push({
      to: "/app/settings",
      label: "Settings",
      current: onSettings,
      icon: <SettingsIcon />,
    });

  return (
    <>
      <SkipLink className="no-print" />
      <nav
        aria-label="Materials"
        className="work-chrome fixed inset-y-0 left-0 z-30 hidden w-20 flex-col border-r border-hairline bg-paper px-2 py-4 min-[1024px]:flex min-[1280px]:w-56"
      >
        <div className="mb-4 flex items-center gap-3 px-1">
          <Mark logoUrl={preferences.logoDataUrl} title={title} />
          <span className="rail-label font-sans text-label font-medium">
            {title}
          </span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {rail.map((item) => (
            <RailLink
              key={item.to}
              to={item.to}
              label={item.label}
              current={item.current}
              icon={item.icon}
            />
          ))}
        </div>
        <button
          type="button"
          className="nav-link mt-2 w-full justify-start gap-3 px-3"
          onClick={() => void lock()}
        >
          <LockIcon />
          <span className="rail-label">Lock</span>
        </button>
      </nav>
      <Main className="work-main min-h-dvh bg-paper min-[1024px]:pl-20 min-[1280px]:pl-56">
        <div className="mx-auto grid w-full max-w-app gap-6 page-x py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] min-[1024px]:pb-10">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <Type as="p" variant="label" tone="accent">
                {title}
              </Type>
              <Type variant="caption">
                {staff
                  ? `${staff.label}, ${roleTitle({ id: staff.roleId, label: staff.roleLabel })}`
                  : "Owner"}
              </Type>
            </div>
          </header>
          {banner ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Notice tone="alert">{banner}</Notice>
              <Pill variant="quiet" onClick={clearBanner}>
                Dismiss
              </Pill>
            </div>
          ) : null}
          <OfflineStrip />
          <Outlet />
        </div>
      </Main>
      <nav
        aria-label="Materials"
        className="work-chrome fixed inset-x-0 bottom-0 z-30 flex border-t border-hairline bg-paper pb-[env(safe-area-inset-bottom)] min-[1024px]:hidden"
      >
        <TabLink
          to="/app"
          label="Picture"
          current={pictureCurrent}
          icon={<HomeIcon />}
        />
        {canUse ? (
          <TabLink
            to="/app/used"
            label="Used"
            current={usedCurrent}
            icon={<StockIcon />}
          />
        ) : null}
        {canView ? (
          <TabLink
            to="/app/stock"
            label="Stock"
            current={stockCurrent}
            icon={<StockIcon />}
          />
        ) : null}
        {canView ? (
          <TabLink
            to="/app/deliveries"
            label="Received"
            current={receiveCurrent}
            icon={<ReceiveIcon />}
          />
        ) : null}
        <button
          type="button"
          className="work-tab"
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          onClick={() => setMoreOpen(true)}
        >
          <MoreIcon />
          <span>More</span>
        </button>
      </nav>
      <Dialog open={moreOpen} title="More" onClose={() => setMoreOpen(false)}>
        <div className="grid gap-2">
          {canPurchase ? (
            <Link
              to="/app/orders"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Ordered
            </Link>
          ) : null}
          {canView ? (
            <Link
              to="/app/recall"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Recall
            </Link>
          ) : null}
          {canView ? (
            <Link
              to="/app/transfers"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Transfers
            </Link>
          ) : null}
          {canPurchase ? (
            <Link
              to="/app/invoices"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Invoices
            </Link>
          ) : null}
          {canView ? (
            <Link
              to="/app/activity"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Activity
            </Link>
          ) : null}
          {canView ? (
            <Link
              to="/app/reports"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Reports
            </Link>
          ) : null}
          {showSettings ? (
            <Link
              to="/app/settings"
              className="nav-link"
              data-block="true"
              onClick={() => setMoreOpen(false)}
            >
              Settings
            </Link>
          ) : null}
          <button
            type="button"
            className="nav-link"
            data-block="true"
            onClick={() => {
              setMoreOpen(false);
              void lock();
            }}
          >
            Lock
          </button>
        </div>
      </Dialog>
    </>
  );
}

function screenName(path: string): string {
  if (path.startsWith("/app/settings")) return "Settings";
  if (path.startsWith("/app/used")) return "Used";
  if (path.startsWith("/app/stock")) return "Stock";
  if (path.startsWith("/app/deliveries")) return "Received";
  if (path.startsWith("/app/orders")) return "Ordered";
  if (path.startsWith("/app/recall")) return "Recall";
  if (path.startsWith("/app/transfers")) return "Transfers";
  if (path.startsWith("/app/invoices")) return "Invoices";
  if (path.startsWith("/app/activity")) return "Activity";
  if (path.startsWith("/app/reports")) return "Reports";
  return "Stock picture";
}

function RailLink({
  to,
  label,
  current,
  icon,
}: {
  to: string;
  label: string;
  current: boolean;
  icon: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "nav-link w-full justify-start gap-3 px-3",
        current && "text-accent",
      )}
      {...(current ? { "aria-current": "page" as const } : {})}
    >
      {icon}
      <span className="rail-label">{label}</span>
    </Link>
  );
}

function TabLink({
  to,
  label,
  current,
  icon,
}: {
  to: string;
  label: string;
  current: boolean;
  icon: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="work-tab"
      {...(current ? { "aria-current": "page" as const } : {})}
    >
      {icon}
      <span>{label}</span>
    </Link>
  );
}
