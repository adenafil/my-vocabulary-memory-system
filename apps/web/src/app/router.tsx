import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, createBrowserRouter, useLocation } from "react-router";
import { AppShell } from "@/components/shell/app-shell";
import { StickerLoader } from "@/components/ui/sticker";
import { ErrorPage } from "./error-page";
import { ProtectedRoute } from "./protected-route";
import { HomeRedirect } from "./home-redirect";

const LoginPage = lazy(() => import("@/pages/login-page").then(module => ({ default: module.LoginPage })));
const InboxPage = lazy(() => import("@/pages/inbox-page").then(module => ({ default: module.InboxPage })));
const CapturePage = lazy(() => import("@/pages/capture-page").then(module => ({ default: module.CapturePage })));
const SessionsPage = lazy(() => import("@/pages/sessions-page").then(module => ({ default: module.SessionsPage })));
const SessionPage = lazy(() => import("@/pages/session-page").then(module => ({ default: module.SessionPage })));
const SessionTermsPage = lazy(() => import("@/pages/session-terms-page").then(module => ({ default: module.SessionTermsPage })));
const TermsPage = lazy(() => import("@/pages/terms-page").then(module => ({ default: module.TermsPage })));
const ExplorePage = lazy(() => import("@/pages/explore-page").then(module => ({ default: module.ExplorePage })));
const TermDetailPage = lazy(() => import("@/pages/term-detail-page").then(module => ({ default: module.TermDetailPage })));
const TermReviewsPage = lazy(() => import("@/pages/term-reviews-page").then(module => ({ default: module.TermReviewsPage })));
const StatsPage = lazy(() => import("@/pages/stats-page").then(module => ({ default: module.StatsPage })));
const SettingsPage = lazy(() => import("@/pages/settings-page").then(module => ({ default: module.SettingsPage })));
const ReviewPage = lazy(() => import("@/pages/review-page").then(module => ({ default: module.ReviewPage })));
const QuickReviewPage = lazy(() => import("@/pages/quick-review-page").then(module => ({ default: module.QuickReviewPage })));
const SharePage = lazy(() => import("@/pages/share-page").then(module => ({ default: module.SharePage })));
const pending = <div className="grid min-h-[calc(100dvh_-_var(--header-offset))] place-items-center p-6"><StickerLoader /></div>;
const suspended = (page: ReactNode) => <Suspense fallback={pending}>{page}</Suspense>;

function ExploreRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: "/moments", search: location.search, hash: location.hash }} replace />;
}

export const router = createBrowserRouter([
  { path: "/login", element: suspended(<LoginPage />), errorElement: <ErrorPage /> },
  { Component: ProtectedRoute, errorElement: <ErrorPage />, children: [{ Component: AppShell, children: [{ index: true, element: <HomeRedirect /> }, { path: "sessions", element: suspended(<SessionsPage />) }, { path: "sessions/:sessionId", element: suspended(<SessionPage />) }, { path: "sessions/:sessionId/terms", element: suspended(<SessionTermsPage />) }, { path: "inbox", element: suspended(<InboxPage />) }, { path: "moments", element: suspended(<ExplorePage />) }, { path: "explore", element: <ExploreRedirect /> }, { path: "terms", element: suspended(<TermsPage />) }, { path: "terms/:termId", element: suspended(<TermDetailPage />) }, { path: "terms/:termId/reviews", element: suspended(<TermReviewsPage />) }, { path: "stats", element: suspended(<StatsPage />) }, { path: "settings", element: suspended(<SettingsPage />) }, { path: "review", element: suspended(<ReviewPage />) }, { path: "review/quick/:termId/:encounterId", element: suspended(<QuickReviewPage />) }, { path: "captures/:captureId", element: suspended(<CapturePage />) }] }, { path: "share", element: suspended(<SharePage />) }] },
  { path: "*", element: <ErrorPage notFound /> },
]);
