import { useEffect, useState, lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import BottomNav from "./components/BottomNav";
import PageTransition from "./components/PageTransition";
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import NativeBackHandler from './components/NativeBackHandler';
import ActivityTracker from './components/ActivityTracker';
import PaidAccessGate from './components/PaidAccessGate';
import AccountProfileGate from './components/AccountProfileGate';
import MembershipRequiredGate from './components/MembershipRequiredGate';
import AppLoadingScreen from './components/AppLoadingScreen';
import { isNativeIOS, currentAppleSubscriptionAccess } from '@/lib/appleSubscriptions';
import { isOwner } from '@/lib/ownerAccess';
import { base44 } from '@/api/base44Client';
import { Capacitor } from '@capacitor/core';
// Add page imports here
const Home = lazy(() => import('./pages/Home'));
const PublicPreview = lazy(() => import('./pages/PublicPreview'));
const QuarryMarketplace = lazy(() => import('./pages/QuarryMarketplace'));
const ListingDetail = lazy(() => import('./pages/ListingDetail'));
const LandPropertyDetail = lazy(() => import('./pages/LandPropertyDetail'));
const MineSiteDetail = lazy(() => import('./pages/MineSiteDetail'));
const AdminActivity = lazy(() => import('./pages/AdminActivity'));
const AdminDataSync = lazy(() => import('./pages/AdminDataSync'));
const AdminReports = lazy(() => import('./pages/AdminReports'));
const AdminLeadInbox = lazy(() => import('./pages/AdminLeadInbox'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const TermsOfUse = lazy(() => import('./pages/TermsOfUse'));
const AccountDeletion = lazy(() => import('./pages/AccountDeletion'));
const DealDesk = lazy(() => import('./pages/DealDesk'));
const Subscription = lazy(() => import('./pages/Subscription'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const OAuthConsent = lazy(() => import('./pages/OAuthConsent'));
const Support = lazy(() => import('./pages/Support'));
const MineralValueGuide = lazy(() => import('./pages/MineralValueGuide'));
const MineralIntelligence = lazy(() => import('./pages/MineralIntelligence'));
const AdminSellerReview = lazy(() => import('./pages/AdminSellerReview'));
const QuarryWatchlist = lazy(() => import('./pages/QuarryWatchlist'));
const DealInvestor = lazy(() => import('./pages/DealInvestor'));
const SellProperty = lazy(() => import('./pages/SellProperty'));
const SellerPortal = lazy(() => import('./pages/SellerPortal'));
const SellerDashboard = lazy(() => import('./pages/SellerDashboard'));
const BuyerProfile = lazy(() => import('./pages/BuyerProfile'));
const MyOpportunities = lazy(() => import('./pages/MyOpportunities'));
const Profile = lazy(() => import('./pages/Profile'));
const Network = lazy(() => import('./pages/Network'));
const NetworkIntel = lazy(() => import('./pages/NetworkIntel'));
const CompanyNetworkDetail = lazy(() => import('./pages/CompanyNetworkDetail'));
const NetworkWatchlist = lazy(() => import('./pages/NetworkWatchlist'));
const NetworkDeals = lazy(() => import('./pages/NetworkDeals'));
const NetworkPostDeal = lazy(() => import('./pages/NetworkPostDeal'));
const NetworkDealDetail = lazy(() => import('./pages/NetworkDealDetail'));
const NetworkDealActivity = lazy(() => import('./pages/NetworkDealActivity'));
const OwnershipIntelligence = lazy(() => import('./pages/OwnershipIntelligence'));
const LandIntelligence = lazy(() => import('./pages/LandIntelligence'));
const Messages = lazy(() => import('./pages/Messages'));
const IntelligenceHub = lazy(() => import('./pages/IntelligenceHub'));
const LeadSetup = lazy(() => import('./pages/LeadSetup'));
const QuarryIntelligence = lazy(() => import('./pages/QuarryIntelligence'));
const ConversionDashboard = lazy(() => import('./pages/ConversionDashboard'));
const DataSources = lazy(() => import('./pages/DataSources'));
const DueDiligenceRequest = lazy(() => import('./pages/DueDiligenceRequest'));
const USGeologyMap = lazy(() => import('./pages/USGeologyMap'));
const Enterprise = lazy(() => import('./pages/Enterprise'));

// Google Ads gtag bootstrap — module scope so window.gtag exists before any
// child effect fires a conversion (e.g. returning from Stripe checkout).
if (typeof document !== 'undefined' && !window.__gads_loaded) {
  window.__gads_loaded = true;
  window.dataLayer = window.dataLayer || [];
  const inIframe = (() => { try { return window.self !== window.top; } catch { return true; } })();
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
    if (inIframe) {
      try {
        const args = Array.prototype.slice.call(arguments);
        const cmd = args[0];
        window.parent.postMessage({
          type: 'base44_gtag_event',
          event: {
            source: 'gtag',
            timestamp: new Date().toLocaleTimeString(),
            command: cmd,
            params: args.slice(1),
            type: cmd === 'event' ? (args[1] || 'event') : cmd,
          },
        }, '*');
      } catch (_e) { /* relay must not break gtag */ }
    }
  };
  const s = document.createElement('script');
  s.src = 'https://www.googletagmanager.com/gtag/js?id=AW-18504553803';
  s.async = true;
  document.head.appendChild(s);
  window.gtag('js', new Date());
  window.gtag('config', 'AW-18504553803', { send_page_view: false });
}

const PageLoader = () => <AppLoadingScreen />;

const RequireSignedIn = ({ children }) => {
  const { user, isLoadingAuth, isLoadingPublicSettings } = useAuth();
  const location = useLocation();

  if (isLoadingAuth || isLoadingPublicSettings) return <PageLoader />;
  if (!user?.id) {
    const returnTo = `${location.pathname}${location.search || ""}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }
  return children;
};

const RequireAdmin = ({ children }) => {
  const { user, isLoadingAuth, isLoadingPublicSettings } = useAuth();

  if (isLoadingAuth || isLoadingPublicSettings) return <PageLoader />;
  // Owner addresses count as admin here too, so the owner keeps access to her own
  // admin tools when her Apple sign-in resolves to the non-admin relay record.
  if (!user?.id || (user.role !== "admin" && !isOwner(user))) return <Navigate to="/" replace />;
  return children;
};

const AuthenticatedApp = () => {
  const { user, isLoadingAuth, isLoadingPublicSettings, authError } = useAuth();
  const { pathname, search } = useLocation();
  // Account-first web and mobile. Legal/help/auth routes stay public.
  // Verified legacy Apple purchasers can keep using previously paid access.
  const publicAccountPaths = ['/', '/preview', '/subscribe', '/sell', '/due-diligence', '/data-sources', '/enterprise', '/login', '/register', '/forgot-password', '/reset-password', '/oauth/consent', '/privacy', '/terms', '/support', '/account/delete', '/account-deletion'];
  const checkoutParams = new URLSearchParams(search);
  const checkoutReturn = pathname === '/subscribe' && checkoutParams.get('checkout') === 'success' && Boolean(checkoutParams.get('session_id'));
  const nativeIOS = isNativeIOS();
  const [legacyAppleAccess, setLegacyAppleAccess] = useState({ checked: false, active: false });
  useEffect(() => {
    if (!nativeIOS || user?.id || isLoadingAuth || isLoadingPublicSettings) return;
    let cancelled = false;
    currentAppleSubscriptionAccess().then((access) => {
      if (!cancelled) setLegacyAppleAccess({ checked: true, active: Boolean(access?.active && access?.professional) });
    }).catch(() => { if (!cancelled) setLegacyAppleAccess({ checked: true, active: false }); });
    return () => { cancelled = true; };
  }, [nativeIOS, user?.id, isLoadingAuth, isLoadingPublicSettings, pathname]);
  const requiresAccount = !publicAccountPaths.includes(pathname) && !(checkoutReturn && !Capacitor.isNativePlatform());
  const publicPath = isNativeIOS() || ['/', '/preview', '/discover', '/search', '/subscribe', '/privacy', '/terms', '/support', '/data-sources', '/sell', '/due-diligence', '/get-started', '/account/delete', '/account-deletion', '/login', '/register', '/forgot-password', '/reset-password', '/oauth/consent', '/us-geology-map', '/enterprise'].includes(pathname);
  const hideBottomNav = ["/login", "/register", "/forgot-password", "/reset-password", "/oauth/consent", "/preview"].includes(pathname) || (pathname === "/" && !user?.id);

  useEffect(() => {
    const pageSeo = {
      "/": {
        title: "Sticks & Stone Land Co. | Quarry & Aggregate Intelligence",
        description: "Sticks & Stone Land Co. maps quarry and aggregate properties with source-linked ownership, geology, permit, and market intelligence."
      },
      "/preview": {
        title: "Sample Quarry Record | Sticks & Stone Land Co.",
        description: "See a source-linked sample quarry record from Sticks & Stone Land Co., then create an account to search quarry and aggregate properties."
      },
      "/discover": {
        title: "Explore Quarry Intelligence | S&S Rock Holdings",
        description: "Discover what S&S Rock Holdings offers: quarry intelligence, property research, mineral data, and a full sample record."
      },
      "/subscribe": {
        title: "$39 Full Quarry Intelligence | S&S Rock Holdings",
        description: "Unlock full S&S Rock Holdings quarry intelligence for $39/month, including ownership, parcel, geology, permits, production, valuation context, and opportunity intelligence."
      },
      "/privacy": {
        title: "Privacy Policy | S&S Rock Holdings",
        description: "Read the S&S Rock Holdings privacy policy for the quarry intelligence marketplace and mobile applications."
      },
      "/terms": {
        title: "Terms of Use | S&S Rock Holdings",
        description: "Read the terms governing use of S&S Rock Holdings quarry, mineral, ownership, geology, permit, production, and marketplace intelligence."
      },
      "/support": {
        title: "Support | S&S Rock Holdings",
        description: "Get help with S&S Rock Holdings quarry intelligence, subscriptions, accounts, marketplace features, and data access."
      },
      "/data-sources": {
        title: "Quarry Data Sources | S&S Rock Holdings",
        description: "See the public and industry data sources behind S&S Rock Holdings quarry intelligence, including mine, permit, geology, ownership, parcel, and production information."
      },
      "/sell": {
        title: "Sell or List a Quarry | S&S Rock Holdings",
        description: "Submit a quarry, aggregate property, mineral property, or industrial land opportunity to S&S Rock Holdings for confidential review."
      },
      "/due-diligence": {
        title: "Request Due Diligence & Research | S&S Rock Holdings",
        description: "Request confidential due diligence research on a quarry, land parcel, operator, or potential acquisition. No account required."
      },
      "/search": {
        title: "Search Quarries & Mine Sites | S&S Rock Holdings",
        description: "Search quarry properties, mine sites, aggregate operations, mineral occurrences, rock types, counties, states, and mine IDs with S&S Rock Holdings."
      },
      "/quarry-intelligence": {
        title: "Quarry Intelligence | S&S Rock Holdings",
        description: "Explore quarry intelligence including ownership, acreage, parcels, geology, permits, production, valuation context, and mapped mine-site data."
      },
      "/intelligence": {
        title: "Industrial Quarry Intelligence | S&S Rock Holdings",
        description: "Use quarry, aggregate, mineral, ownership, permit, geology, production, and market intelligence to research industrial property opportunities."
      },
      "/land-intelligence": {
        title: "Tennessee Land Intelligence | S&S Rock Holdings",
        description: "Investigate Tennessee land parcels with public-source mapping, acreage, owner fields, tax appraisal, deed references and links to quarry geology research."
      },
      "/mineral-intelligence": {
        title: "Mineral Intelligence | S&S Rock Holdings",
        description: "Explore mineral occurrences, geology, rock types, mine-site context, and public-source mineral intelligence from S&S Rock Holdings."
      },
      "/network": {
        title: "Quarry Industry Network | S&S Rock Holdings",
        description: "Connect with quarry, aggregate, hauling, supplier, buyer, seller, investor, and industry professionals through the S&S Rock Holdings network."
      },
      "/us-geology-map": {
        title: "US Geology Map | S&S Rock Holdings",
        description: "Explore USGS bedrock geology, MRDS mineral deposits, Southeast quarry sites, and verified listings on a national map. Click anywhere for the Macrostrat geologic unit."
      },
      "/enterprise": {
        title: "Enterprise Quarry Intelligence for Teams | S&S Rock Holdings",
        description: "Southeast quarry intelligence for aggregates producers, investors, M&A advisors, and engineering firms. Multi-seat access, API data feed, quarterly bulk refresh, and deal advisory from S&S Rock Holdings."
      }
    };

    const seo = pageSeo[pathname] || pageSeo["/"];
    const canonicalUrl = `https://ssrockholdings.com${pathname === "/" ? "/" : pathname}`;
    const nonIndexable = requiresAccount || pathname.startsWith("/admin/") || ["/login", "/register", "/forgot-password", "/reset-password", "/oauth/consent", "/messages", "/profile", "/buyer-profile", "/seller-portal", "/seller-dashboard", "/opportunities", "/account/delete", "/account-deletion", "/get-started", "/watchlist", "/deal-investor", "/network/watchlist", "/network/deals/new", "/network/deals/activity"].includes(pathname);

    const setMeta = (selector, attribute, value) => {
      let tag = document.head.querySelector(selector);
      if (!tag) {
        tag = document.createElement("meta");
        const match = selector.match(/meta\[(name|property)="([^"]+)"\]/);
        if (match) tag.setAttribute(match[1], match[2]);
        document.head.appendChild(tag);
      }
      tag.setAttribute(attribute, value);
    };

    document.title = seo.title;
    setMeta('meta[name="description"]', "content", seo.description);
    setMeta('meta[name="robots"]', "content", nonIndexable ? "noindex, nofollow" : "index, follow");
    setMeta('meta[property="og:title"]', "content", seo.title);
    setMeta('meta[property="og:description"]', "content", seo.description);
    setMeta('meta[property="og:url"]', "content", canonicalUrl);
    setMeta('meta[name="twitter:title"]', "content", seo.title);
    setMeta('meta[name="twitter:description"]', "content", seo.description);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", canonicalUrl);
  }, [pathname, requiresAccount]);

  // SIGNUP conversion — fires once on a brand-new user's first authenticated render.
  useEffect(() => {
    if (typeof window === 'undefined' || !user || !user.id) return;
    const createdDate = String(user.created_date || '');
    const createdDateUtc = /(?:Z|[+-]\d{2}:?\d{2})$/.test(createdDate) ? createdDate : createdDate + 'Z';
    const createdAtMs = Date.parse(createdDateUtc);
    const isNewSignup = Number.isFinite(createdAtMs) && Date.now() - createdAtMs < 24 * 60 * 60 * 1000;
    if (!isNewSignup) return;
    const signupKey = '_ss_signup_tracked_v1_' + user.id;
    if (!localStorage.getItem(signupKey)) {
      localStorage.setItem(signupKey, '1');
      base44.analytics.track({ eventName: 'signup_completed' });
    }
    const key = '_aw_signup_fired_AW-18504553803/v6olCJfEwZcdEMuq1PdE_' + user.id;
    if (localStorage.getItem(key)) return;
    let tries = 0;
    const fire = () => {
      if (!window.gtag) { if (tries++ < 20) setTimeout(fire, 250); return; }
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      window.gtag('event', 'conversion', {
        send_to: 'AW-18504553803/v6olCJfEwZcdEMuq1PdE',
        transaction_id: user.id,
      });
    };
    fire();
  }, [user]);

  // Show loading spinner while checking app public settings or auth
  if ((isLoadingPublicSettings || isLoadingAuth) && !publicPath) {
    return <PageLoader />;
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered' && !publicPath) {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required' && !publicPath) {
      // Do not globally force Login here. Paid guest web sessions and anonymous
      // App Store subscribers are allowed through their purchase gates, while
      // account-only routes enforce sign-in with RequireSignedIn/RequireAdmin.
    }
  }

  if (requiresAccount) {
    if (isLoadingPublicSettings || isLoadingAuth) return <PageLoader />;
    if (!user?.id && nativeIOS && !legacyAppleAccess.checked) return <PageLoader />;
    if (!user?.id && !(nativeIOS && legacyAppleAccess.active)) {
      const returnTo = `${pathname}${search || ''}`;
      return <Navigate to={`/register?returnTo=${encodeURIComponent(returnTo)}`} replace />;
    }
  }

  // Render the main app
  return (
    <>
    <div className={pathname === "/" ? "" : "app-secondary-safe"}>
    <MembershipRequiredGate>
    <AccountProfileGate>
    <Suspense fallback={<PageLoader />}>
    <Routes>
      {/* Add your page Route elements here */}
      <Route path="/" element={<PageTransition>{user?.id ? <QuarryMarketplace /> : <PublicPreview />}</PageTransition>} />
      <Route path="/preview" element={<PageTransition><PublicPreview /></PageTransition>} />
      <Route path="/discover" element={<PageTransition><Home /></PageTransition>} />
      <Route path="/search" element={<PageTransition><QuarryMarketplace /></PageTransition>} />
      <Route path="/quarry-intelligence" element={<PageTransition><QuarryIntelligence /></PageTransition>} />
      <Route path="/listings/:id" element={<PageTransition><ListingDetail /></PageTransition>} />
      <Route path="/land/:id" element={<PageTransition><LandPropertyDetail /></PageTransition>} />
      <Route path="/mines/:id" element={<PageTransition><MineSiteDetail /></PageTransition>} />
      <Route path="/admin/activity" element={<RequireAdmin><AdminActivity /></RequireAdmin>} />
      <Route path="/admin/data-sync" element={<RequireAdmin><AdminDataSync /></RequireAdmin>} />
      <Route path="/admin/reports" element={<RequireAdmin><AdminReports /></RequireAdmin>} />
      <Route path="/admin/leads" element={<RequireAdmin><AdminLeadInbox /></RequireAdmin>} />
      <Route path="/admin/conversions" element={<RequireAdmin><ConversionDashboard /></RequireAdmin>} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfUse />} />
      <Route path="/account/delete" element={<AccountDeletion />} />
      <Route path="/account-deletion" element={<AccountDeletion />} />
      <Route path="/support" element={<PageTransition><Support /></PageTransition>} />
      <Route path="/intelligence" element={<PageTransition><IntelligenceHub /></PageTransition>} />
      <Route path="/get-started" element={<LeadSetup />} />
      <Route path="/mineral-value-guide" element={<PaidAccessGate><MineralValueGuide /></PaidAccessGate>} />
      <Route path="/mineral-intelligence" element={<PageTransition><MineralIntelligence /></PageTransition>} />
      <Route path="/admin/seller-review" element={<RequireAdmin><AdminSellerReview /></RequireAdmin>} />
      <Route path="/admin/deals" element={<RequireAdmin><DealDesk /></RequireAdmin>} />
      <Route path="/watchlist" element={<PageTransition><QuarryWatchlist /></PageTransition>} />
      <Route path="/deal-investor" element={<DealInvestor />} />
      <Route path="/sell" element={<PageTransition><SellProperty /></PageTransition>} />
      <Route path="/seller-portal" element={<RequireSignedIn><PageTransition><SellerPortal /></PageTransition></RequireSignedIn>} />
      <Route path="/seller-dashboard" element={<RequireSignedIn><PageTransition><SellerDashboard /></PageTransition></RequireSignedIn>} />
      <Route path="/buyer-profile" element={<RequireSignedIn><PageTransition><BuyerProfile /></PageTransition></RequireSignedIn>} />
      <Route path="/profile" element={<RequireSignedIn><PageTransition><Profile /></PageTransition></RequireSignedIn>} />
      <Route path="/account" element={<RequireSignedIn><PageTransition><Profile /></PageTransition></RequireSignedIn>} />
      <Route path="/network" element={<PageTransition><Network /></PageTransition>} />
      <Route path="/network/intelligence" element={<PageTransition><NetworkIntel /></PageTransition>} />
      <Route path="/network/company/:companySlug" element={<PageTransition><CompanyNetworkDetail /></PageTransition>} />
      <Route path="/network/watchlist" element={<PageTransition><NetworkWatchlist /></PageTransition>} />
      <Route path="/network/deals" element={<PageTransition><NetworkDeals /></PageTransition>} />
      <Route path="/network/deals/new" element={<PageTransition><NetworkPostDeal /></PageTransition>} />
      <Route path="/network/deals/activity" element={<PageTransition><NetworkDealActivity /></PageTransition>} />
      <Route path="/network/deals/:id" element={<PageTransition><NetworkDealDetail /></PageTransition>} />
      <Route path="/network/community" element={<PageTransition><Network /></PageTransition>} />
      <Route path="/ownership-intelligence" element={<PageTransition><OwnershipIntelligence /></PageTransition>} />
      <Route path="/land-intelligence" element={<PageTransition><LandIntelligence /></PageTransition>} />
      <Route path="/messages" element={<RequireSignedIn><PageTransition><Messages /></PageTransition></RequireSignedIn>} />
      <Route path="/opportunities" element={<RequireSignedIn><PageTransition><MyOpportunities /></PageTransition></RequireSignedIn>} />
      <Route path="/subscribe" element={<Subscription />} />
      <Route path="/data-sources" element={<DataSources />} />
      <Route path="/due-diligence" element={<PageTransition><DueDiligenceRequest /></PageTransition>} />
      <Route path="/us-geology-map" element={<PageTransition><USGeologyMap /></PageTransition>} />
      <Route path="/enterprise" element={<PageTransition><Enterprise /></PageTransition>} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/oauth/consent" element={<OAuthConsent />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </Suspense>
    </AccountProfileGate>
    </MembershipRequiredGate>
    </div>
    {!hideBottomNav && <BottomNav />}
    </>
  );
};


function App() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (e) => document.documentElement.classList.toggle("dark", e.matches);
    apply(mq);
    const handler = (e) => apply(e);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <ScrollToTop />
          <ActivityTracker />
          <NativeBackHandler />
          <AuthenticatedApp />
        </Router>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App