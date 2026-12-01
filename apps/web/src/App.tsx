import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { SetupPage } from "./site/pages/setup";
import { SignInPage } from "./site/pages/sign-in";
import { PublicShell } from "./site/shell";
import { ActivityPage } from "./work/activity";
import { DeliveriesPage } from "./work/deliveries";
import { DispensePage } from "./work/dispense";
import { WorkHome } from "./work/home";
import { RecallPage } from "./work/recall";
import { ReportsPage } from "./work/reports";
import { TransfersPage } from "./work/transfers";
import { WorkFrame } from "./work/frame";
import { InvoicesPage } from "./work/invoices";
import { OfflineProvider } from "./work/offline";
import { OrderPage, OrdersPage } from "./work/orders";
import { WorkProvider } from "./work/session";
import { WorkSettings } from "./work/settings";
import { StockPage } from "./work/stock";

function WorkLayout() {
  return (
    <WorkProvider>
      <OfflineProvider>
        <WorkFrame />
      </OfflineProvider>
    </WorkProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="app" element={<WorkLayout />}>
          <Route index element={<WorkHome />} />
          <Route path="stock" element={<StockPage />} />
          <Route path="deliveries" element={<DeliveriesPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:orderId" element={<OrderPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="dispense" element={<DispensePage />} />
          <Route path="used" element={<DispensePage />} />
          <Route path="recall" element={<RecallPage />} />
          <Route path="transfers" element={<TransfersPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="settings" element={<WorkSettings />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Route>
        <Route element={<PublicShell />}>
          <Route path="signin" element={<SignInPage />} />
          <Route path="setup" element={<SetupPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
