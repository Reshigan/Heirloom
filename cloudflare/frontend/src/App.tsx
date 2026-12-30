import { useEffect, useRef, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from './stores/authStore';
import { isKept } from './lib/kept';
import { getAuthToken, engagementApi } from './services/api';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  isNativePlatform,
  isPushSupported,
  initializePushNotifications,
  onNotificationReceived,
  onNotificationAction,
  removePushNotificationListeners,
} from './services/pushNotificationService';
import { clearChunkReloadFlag } from './lib/chunkReload';
import { PENDING_INVITE_KEY } from './lib/constants';
import { safeRedirect } from './lib/safeRedirect';
import { PwaNudge } from './components/PwaNudge';
import { BottomNav } from './loom/components/BottomNav';
import { ClothBackdrop } from './loom/components/ClothBackdrop';
import { WarpThreads } from './loom/components/WarpThreads';
import { OfflineGate } from './pages/Offline';
import { useLoomTheme, useLoomAccent } from './loom/theme';
import { useDisplayPreferences } from './loom/useDisplayPreferences';

import { Login } from './pages/Login';
import { Signup } from './pages/Signup';
import { NotFound } from './pages/NotFound';
// The home page is eager: its first screen must be readable at once, with no
// chunk fetch (and no loading fallback) between the visitor and the ask form.
import { Marketing as LoomMarketing } from './pages/Marketing';

const ForgotPassword = lazy(() => import('./pages/ForgotPassword').then(m => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then(m => ({ default: m.ResetPassword })));
const Compose = lazy(() => import('./pages/Compose').then(m => ({ default: m.Compose })));
const Record = lazy(() => import('./pages/Record').then(m => ({ default: m.Record })));
const Capture = lazy(() => import('./pages/Capture').then(m => ({ default: m.Capture })));
const PhotoQuick = lazy(() => import('./pages/PhotoQuick').then(m => ({ default: m.PhotoQuick })));
const Family = lazy(() => import('./pages/Family').then(m => ({ default: m.Family })));
const Settings = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings })));
const Billing = lazy(() => import('./pages/Billing').then(m => ({ default: m.Billing })));
const Letters = lazy(() => import('./pages/Letters').then(m => ({ default: m.Letters })));
const AdminLogin = lazy(() => import('./pages/AdminLogin').then(m => ({ default: m.AdminLogin })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const Wrapped = lazy(() => import('./pages/Wrapped'));
const Privacy = lazy(() => import('./pages/Privacy').then(m => ({ default: m.Privacy })));
const Terms = lazy(() => import('./pages/Terms').then(m => ({ default: m.Terms })));
const Trust = lazy(() => import('./pages/Trust').then(m => ({ default: m.Trust })));
const Inherit = lazy(() => import('./pages/Inherit').then(m => ({ default: m.Inherit })));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail').then(m => ({ default: m.VerifyEmail })));
const FutureLetter = lazy(() => import('./pages/FutureLetter').then(m => ({ default: m.FutureLetter })));
const GiftPurchase = lazy(() => import('./pages/GiftPurchase').then(m => ({ default: m.GiftPurchase })));
const GiftRedeem = lazy(() => import('./pages/GiftRedeem').then(m => ({ default: m.GiftRedeem })));
const GiftSuccess = lazy(() => import('./pages/GiftSuccess').then(m => ({ default: m.GiftSuccess })));
const GoldLegacyRedeem = lazy(() => import('./pages/GoldLegacyRedeem').then(m => ({ default: m.GoldLegacyRedeem })));
const Contact = lazy(() => import('./pages/Contact').then(m => ({ default: m.Contact })));
const DeleteAccount = lazy(() => import('./pages/DeleteAccount').then(m => ({ default: m.DeleteAccount })));
const Unsubscribe = lazy(() => import('./pages/Unsubscribe').then(m => ({ default: m.Unsubscribe })));
const LegacyPlan = lazy(() => import('./pages/LegacyPlan').then(m => ({ default: m.LegacyPlan })));
const StoryArtifact = lazy(() => import('./pages/StoryArtifact').then(m => ({ default: m.StoryArtifact })));
const LifeEvents = lazy(() => import('./pages/LifeEvents').then(m => ({ default: m.LifeEvents })));
const RecipientExperience = lazy(() => import('./pages/RecipientExperience').then(m => ({ default: m.RecipientExperience })));
const FounderWelcome = lazy(() => import('./pages/FounderWelcome').then(m => ({ default: m.FounderWelcome })));
const MemoryRoom = lazy(() => import('./pages/MemoryRoom').then(m => ({ default: m.MemoryRoom })));
const StoryView = lazy(() => import('./pages/StoryView').then(m => ({ default: m.StoryView })));
const PersonPage = lazy(() => import('./pages/PersonPage').then(m => ({ default: m.PersonPage })));
const QuickWizard = lazy(() => import('./pages/QuickWizard').then(m => ({ default: m.QuickWizard })));
const Challenges = lazy(() => import('./pages/Challenges').then(m => ({ default: m.Challenges })));
const GiftSubscriptions = lazy(() => import('./pages/GiftSubscriptions').then(m => ({ default: m.GiftSubscriptions })));
const Memorials = lazy(() => import('./pages/Memorials').then(m => ({ default: m.Memorials })));
const MemorialPublic = lazy(() => import('./pages/MemorialPublic').then(m => ({ default: m.MemorialPublic })));
const Milestones = lazy(() => import('./pages/Milestones').then(m => ({ default: m.Milestones })));
const CardView = lazy(() => import('./pages/CardView').then(m => ({ default: m.CardView })));
const MemoryCards = lazy(() => import('./pages/MemoryCards').then(m => ({ default: m.MemoryCards })));
const NoteRead = lazy(() => import('./pages/NoteRead').then(m => ({ default: m.NoteRead })));
const Ask = lazy(() => import('./pages/Ask').then(m => ({ default: m.Ask })));
const AskAnswer = lazy(() => import('./pages/AskAnswer').then(m => ({ default: m.AskAnswer })));
const GiftYear = lazy(() => import('./pages/GiftYear').then(m => ({ default: m.GiftYear })));
const Voices = lazy(() => import('./pages/Voices').then(m => ({ default: m.Voices })));
const Keep = lazy(() => import('./pages/Keep').then(m => ({ default: m.Keep })));
const AskBook = lazy(() => import('./pages/AskBook').then(m => ({ default: m.AskBook })));

// Heirloom v2 pages
const InterviewMode = lazy(() => import('./pages/InterviewMode').then(m => ({ default: m.InterviewMode })));
const TimeCapsulePage = lazy(() => import('./pages/TimeCapsule').then(m => ({ default: m.TimeCapsule })));
const MemoryMap = lazy(() => import('./pages/MemoryMap').then(m => ({ default: m.MemoryMap })));
const BookBuilder = lazy(() => import('./pages/BookBuilder').then(m => ({ default: m.BookBuilder })));
const BookSuccess = lazy(() => import('./pages/BookSuccess').then(m => ({ default: m.BookSuccess })));
const FamilyFeed = lazy(() => import('./pages/FamilyFeed').then(m => ({ default: m.FamilyFeed })));
const OnThisDay = lazy(() => import('./pages/OnThisDay').then(m => ({ default: m.OnThisDay })));
const GiftAMemory = lazy(() => import('./pages/GiftAMemory').then(m => ({ default: m.GiftAMemory })));
const GiftReceive = lazy(() => import('./pages/GiftReceive').then(m => ({ default: m.GiftReceive })));
const ThreadDetail = lazy(() => import('./pages/ThreadDetail').then(m => ({ default: m.ThreadDetail })));
const ThreadCompose = lazy(() => import('./pages/ThreadCompose').then(m => ({ default: m.ThreadCompose })));
const DailySentence = lazy(() => import('./pages/DailySentence').then(m => ({ default: m.DailySentence })));
const FoundersWall = lazy(() => import('./pages/FoundersWall').then(m => ({ default: m.FoundersWall })));
const Inbox = lazy(() => import('./pages/Inbox').then(m => ({ default: m.Inbox })));
const SearchPage = lazy(() => import('./pages/SearchPage').then(m => ({ default: m.SearchPage })));
const ExportPage = lazy(() => import('./pages/ExportPage').then(m => ({ default: m.ExportPage })));
const Join = lazy(() => import('./pages/Join').then(m => ({ default: m.Join })));

// Wave 1-3 routes
const Today           = lazy(() => import('./pages/Today').then(m => ({ default: m.Today })));
const Pricing         = lazy(() => import('./pages/Pricing').then(m => ({ default: m.Pricing })));
const Showcase        = lazy(() => import('./pages/Showcase').then(m => ({ default: m.Showcase })));
const Onboarding      = lazy(() => import('./pages/Onboarding').then(m => ({ default: m.Onboarding })));
const HelpSupport     = lazy(() => import('./pages/HelpSupport').then(m => ({ default: m.HelpSupport })));
const InviteCard      = lazy(() => import('./pages/InviteCard').then(m => ({ default: m.InviteCard })));
const Memories        = lazy(() => import('./pages/Memories').then(m => ({ default: m.Memories })));

const ThreadsIndex    = lazy(() => import('./pages/ThreadsIndex').then(m => ({ default: m.ThreadsIndex })));
const PwaHome         = lazy(() => import('./pages/PwaHome').then(m => ({ default: m.PwaHome })));
const Descent         = lazy(() => import('./pages/Descent').then(m => ({ default: m.Descent })));
const LoomIndex       = lazy(() => import('./pages/LoomIndex').then(m => ({ default: m.LoomIndex })));
const InheritanceCard = lazy(() => import('./pages/InheritanceCard').then(m => ({ default: m.InheritanceCard })));

// Book + scenario pages
const BookPage              = lazy(() => import('./pages/BookPage').then(m => ({ default: m.BookPage })));
const ScenarioWeddingDay    = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioWeddingDay })));
const ScenarioEighteenth    = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioEighteenthBirthday })));
const ScenarioAfterIGo      = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioAfterIGo })));
const ScenarioGrandchildren = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioFutureGrandchildren })));
const ScenarioVoiceUnborn   = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioVoiceForTheUnborn })));
const ScenarioGone          = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioWhenSomeoneIsGone })));
const ScenarioFirstYear     = lazy(() => import('./pages/ScenarioPages').then(m => ({ default: m.ScenarioTheirFirstYear })));

// The Loom — the live marketing + design system.
// See cloudflare/frontend/src/loom/DESIGN.md.
const LoomThreshold = lazy(() => import('./pages/Threshold').then(m => ({ default: m.Threshold })));
const FirstThread = lazy(() => import('./pages/FirstThread').then(m => ({ default: m.FirstThread })));
const LoomTiedOff = lazy(() => import('./pages/TiedOff').then(m => ({ default: m.TiedOff })));
const LoomUnlock = lazy(() => import('./pages/Unlock').then(m => ({ default: m.Unlock })));
const LoomReadingRoom = lazy(() => import('./pages/ReadingRoom').then(m => ({ default: m.ReadingRoom })));
const LoomConstellation = lazy(() => import('./pages/Constellation').then(m => ({ default: m.Constellation })));
const ColourOfUs = lazy(() => import('./pages/ColourOfUs').then(m => ({ default: m.ColourOfUs })));
const LoomLetterRoom = lazy(() => import('./pages/LetterRoom').then(m => ({ default: m.LetterRoom })));
const LoomVoiceRoom = lazy(() => import('./pages/VoiceRoom').then(m => ({ default: m.VoiceRoom })));
const LoomProfile = lazy(() => import('./pages/Profile').then(m => ({ default: m.Profile })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

const ARCHIVE = 'heirloom:archive';

function OneProduct({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuthStore();
  if (pathname === '/archive') { try { localStorage.setItem(ARCHIVE, '1'); } catch { /* private mode */ } return <Navigate to="/loom" replace />; }
  let open = false; try { open = localStorage.getItem(ARCHIVE) === '1'; } catch { /* private mode */ }
  if (!open && !isKept(pathname)) return <Navigate to={isAuthenticated ? '/ask' : '/'} replace />;
  return <>{children}</>;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, _hasHydrated } = useAuthStore();
  const location = useLocation();
  if (!_hasHydrated) return <div style={{ minHeight: '100vh', backgroundColor: 'var(--ink)' }} />;
  if (isAuthenticated) return <>{children}</>;
  const redirect = encodeURIComponent(location.pathname + location.search);
  // A shared question link (/ask?q=...) is opened by people who have no account
  // yet: show them the question on the home page before asking for anything.
  const shared = location.pathname === '/ask' ? new URLSearchParams(location.search).get('q') : null;
  if (shared) return <Navigate to={`/?q=${encodeURIComponent(shared)}`} replace />;
  return <Navigate to={location.pathname === '/ask/new' ? `/signup?redirect=${redirect}` : `/login?redirect=${redirect}`} replace />;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const hasToken = Boolean(localStorage.getItem('adminToken') && localStorage.getItem('adminUser'));
  return hasToken ? <>{children}</> : <Navigate to="/admin/login" replace />;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, _hasHydrated } = useAuthStore();
  if (!_hasHydrated) return <div style={{ minHeight: '100vh', backgroundColor: 'var(--ink)' }} />;
  if (isAuthenticated) {
    // Honor a ?redirect= param so gift/redeem flows land on the right page after login.
    // Sanitized via safeRedirect to prevent open redirect (same-origin paths only).
    const params = new URLSearchParams(window.location.search);
    // Must agree with Signup's own navigate, or this guard wins the race and bounces them.
    const to = safeRedirect(params.get('redirect'), '/ask');
    return <Navigate to={to} replace />;
  }
  return <>{children}</>;
}

function PendingInviteAcceptor() {
  const { user, isAuthenticated } = useAuthStore();
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    const code = localStorage.getItem(PENDING_INVITE_KEY);
    if (!code) return;
    // Only remove the code after the API call succeeds; on failure it stays
    // in localStorage and will be retried on the next load.
    engagementApi.acceptFamilyInvite(code)
      .then(() => {
        localStorage.removeItem(PENDING_INVITE_KEY);
      })
      .catch((err) => {
        console.error('Failed to accept family invite:', err);
      });
  }, [isAuthenticated, user]);
  return null;
}

/**
 * AuthBoot — keeps a returning user signed in. On launch (PWA or web), once the
 * persisted auth state has rehydrated, if a token is on disk we revalidate it
 * against /auth/me. Success refreshes the user; failure (expired/revoked, and
 * the api.ts refresh-token flow couldn't save it) clears tokens so the guards
 * fall through to /login. This is what makes the installed PWA "remember login
 * and open directly" instead of trusting a stale persisted flag.
 */
function AuthBoot() {
  const { _hasHydrated, fetchUser } = useAuthStore();
  useEffect(() => {
    if (!_hasHydrated) return;
    if (getAuthToken()) fetchUser();
  }, [_hasHydrated, fetchUser]);
  return null;
}

function PushNotificationHandler() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthStore();

  useEffect(() => {
    if (!isAuthenticated || !isNativePlatform()) return;

    if (!isPushSupported()) return;
    initializePushNotifications();
    onNotificationReceived(() => {});
    onNotificationAction((action) => {
      const data = action.notification.data as { route?: string } | undefined;
      if (data?.route) navigate(data.route);
    });
    return removePushNotificationListeners;
  }, [isAuthenticated, navigate]);

  return null;
}

/**
 * LoomShellRoot — the .loom[data-theme] wrapper around the entire app.
 *
 * Two effects:
 *   1. Establishes the Loom CSS variables (--loom-ink, --loom-bone,
 *      --loom-warm, …) on every page in the tree. The bridge in
 *      loom-bridge.css then re-themes legacy v1/v2 Tailwind utilities
 *      (bg-void, text-paper, font-body, .btn-primary, .card, …) to
 *      Loom values, so the entire app inherits the Loom palette and
 *      type without each page being rewritten.
 *   2. Drops the v1/v2 EternalBackground / ComfortSettings chrome
 *      entirely — the Loom is the canonical design now.
 *
 * Theme persists via useLoomTheme (localStorage key "heirloom-theme"),
 * so /loom/marketing's vault/paper toggle carries through to /dashboard
 * and back.
 */
function LoomShellRoot({ children }: { children: React.ReactNode }) {
  // The Deep is water-only — useLoomTheme pins data-theme="dark" app-wide.
  useLoomTheme();
  // Mount the accent hook app-wide: applies data-accent on <html> and keeps it
  // synced across tabs (theme-boot cold-boots it; Settings drives live changes).
  useLoomAccent();
  const { textScale, highContrast } = useDisplayPreferences();
  // The Deep is deep water only — always 'dark'. `theme` is retained for the
  // hook contract but is always 'dark' now (see src/loom/theme.ts).
  const resolved: 'light' | 'dark' = 'dark';
  return (
    <div className="loom" data-theme={resolved} data-text-scale={String(textScale)} data-contrast={highContrast ? 'true' : undefined} style={{ minHeight: '100vh', position: 'relative', background: 'var(--ink)' }}>
      {/* Global cloth substrate — the woven canvas behind every screen,
          mounted once. On home surfaces the cloth is the screen and answers
          touch (whispers route via window-level listeners, so pointer-events
          stays none here); in the rooms it recedes behind the veil. */}
      <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
        <ClothBackdrop />
      </div>
      <div style={{ position: 'relative', zIndex: 1, minHeight: '100vh' }}>
        {/* Warp-first loading: while a room's code is fetched, the loom is
            strung — vertical warp threads rise over the cloth (no spinner). */}
        <Suspense fallback={<WarpThreads />}>
          {children}
        </Suspense>
      </div>
    </div>
  );
}

/**
 * WovenPassage — the route transition. Moving between rooms re-keys this
 * wrapper on the pathname so the incoming room weaves in: a 360ms rise on
 * the one canonical curve (globals.css `.woven-route`). The cloth backdrop
 * persists beneath, so the passage reads as a new cloth panel sliding onto
 * the same loom — never a hard cut.
 */
function WovenPassage({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const wrapperRef = useRef<HTMLDivElement>(null);
  // On navigation, move focus to the incoming room and reset scroll so screen
  // readers land on fresh content instead of a stale element behind the change.
  useEffect(() => {
    window.scrollTo(0, 0);
    wrapperRef.current?.focus();
  }, [location.pathname]);
  return (
    <div ref={wrapperRef} tabIndex={-1} key={location.pathname} className="woven-route" style={{ outline: 'none' }}>
      {children}
    </div>
  );
}

export default function App() {
  // Clear the chunk-reload flag once the app has mounted successfully so
  // a future redeploy can recover stale tabs (see lib/chunkReload.ts).
  useEffect(() => {
    clearChunkReloadFlag();
  }, []);

  // Clear the React Query cache when logout fires so stale user data is not
  // served to the next account on a shared device (F6).
  useEffect(() => {
    const handler = () => queryClient.clear();
    window.addEventListener('heirloom-logout', handler);
    return () => window.removeEventListener('heirloom-logout', handler);
  }, []);

  return (
    <HelmetProvider>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          {/* Honour the OS "reduce motion" setting across every framer-motion
              animation in the app — rule 4: motion only when it carries meaning. */}
          <MotionConfig reducedMotion="user">
          <AuthBoot />
          <PushNotificationHandler />
          <PendingInviteAcceptor />
          <PwaNudge />
          <LoomShellRoot>
          <WovenPassage>
          <OfflineGate>
          <OneProduct>
          <Routes>
          {/* Public routes */}
          <Route path="/" element={<LoomMarketing />} />
                              <Route path="/daily" element={<DailySentence />} />
                              <Route path="/founders-wall" element={<FoundersWall />} />
                              <Route path="/privacy" element={<Privacy />} />
                              <Route path="/terms" element={<Terms />} />
                              <Route path="/security" element={<Trust />} />
                              <Route path="/contact" element={<Contact />} />
                              <Route path="/delete-account" element={<DeleteAccount />} />
                              <Route path="/unsubscribe" element={<Unsubscribe />} />
                                                            {/* Founder SKU withdrawn from sale — the page redirects to pricing.
                                                                /founder/welcome stays live for in-flight Stripe callbacks. */}
                                                            <Route path="/founder" element={<Navigate to="/pricing" replace />} />
                                                            <Route path="/founder/welcome" element={<FounderWelcome />} />
                                                            <Route path="/memory-room/:token" element={<MemoryRoom />} />
                                                            <Route path="/story/:token" element={<StoryView />} />
                                                            <Route path="/inherit/:token" element={<Inherit />} />
                              <Route path="/verify-email" element={<VerifyEmail />} />
                                                            <Route path="/gift" element={<GiftPurchase />} />
                                                            <Route path="/join" element={<Join />} />
                                                            <Route path="/gift/redeem" element={<GiftRedeem />} />
                                                            <Route path="/gift/success" element={<GiftSuccess />} />
                                                            <Route path="/gold/redeem" element={<GoldLegacyRedeem />} />
                                                            <Route path="/card/:id" element={<CardView />} />
                                                            <Route path="/m/:token" element={<MemorialPublic />} />
                                                            <Route path="/note/:token" element={<NoteRead />} />
          <Route path="/q/:token" element={<AskAnswer />} />
          <Route path="/gift/year" element={<GiftYear />} />
          <Route path="/ask" element={<ProtectedRoute><Ask /></ProtectedRoute>} />
          <Route path="/ask/new" element={<ProtectedRoute><Ask /></ProtectedRoute>} />
          <Route path="/ask/voices" element={<ProtectedRoute><Voices /></ProtectedRoute>} />
          <Route path="/ask/voices/:id" element={<ProtectedRoute><Voices /></ProtectedRoute>} />
          <Route path="/ask/keep" element={<ProtectedRoute><Keep /></ProtectedRoute>} />
          <Route path="/ask/book" element={<ProtectedRoute><AskBook /></ProtectedRoute>} />
          <Route path="/gift-memory/:token" element={<GiftReceive />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/showcase" element={<Showcase />} />
          <Route path="/inheritance/:token" element={<InheritanceCard />} />
          <Route path="/book" element={<ProtectedRoute><BookPage /></ProtectedRoute>} />
          <Route path="/for/wedding-day" element={<ScenarioWeddingDay />} />
          <Route path="/for/eighteenth-birthday" element={<ScenarioEighteenth />} />
          <Route path="/for/after-i-go" element={<ScenarioAfterIGo />} />
          <Route path="/for/grandchildren" element={<ScenarioGrandchildren />} />
          <Route path="/for/voice-for-the-unborn" element={<ScenarioVoiceUnborn />} />
          <Route path="/for/when-someone-is-gone" element={<ScenarioGone />} />
          <Route path="/for/their-first-year" element={<ScenarioFirstYear />} />
          <Route
            path="/login"
            element={
              <PublicRoute>
                <Login />
              </PublicRoute>
            }
          />
                    <Route
                      path="/signup"
                      element={
                        <PublicRoute>
                          <Signup />
                        </PublicRoute>
                      }
                    />
                    <Route
                      path="/forgot-password"
                      element={
                        <PublicRoute>
                          <ForgotPassword />
                        </PublicRoute>
                      }
                    />
                    <Route
                      path="/reset-password"
                      element={
                        <PublicRoute>
                          <ResetPassword />
                        </PublicRoute>
                      }
                    />

                    {/* Protected routes */}
          <Route
            path="/dashboard"
            element={<Navigate to="/ask" replace />}
          />
          <Route path="/memories" element={<ProtectedRoute><Memories /></ProtectedRoute>} />
          <Route
            path="/capture"
            element={
              <ProtectedRoute>
                <Capture />
              </ProtectedRoute>
            }
          />
          <Route
            path="/compose"
            element={
              <ProtectedRoute>
                <Compose />
              </ProtectedRoute>
            }
          />
          <Route
            path="/record"
            element={
              <ProtectedRoute>
                <Record />
              </ProtectedRoute>
            }
          />
          <Route
            path="/photo"
            element={
              <ProtectedRoute>
                <PhotoQuick />
              </ProtectedRoute>
            }
          />
          <Route
            path="/family"
            element={
              <ProtectedRoute>
                <Family />
              </ProtectedRoute>
            }
          />
                    <Route
                      path="/family/:id"
                      element={
                        <ProtectedRoute>
                          <Family />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/person/:id"
                      element={
                        <ProtectedRoute>
                          <PersonPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/quick"
                      element={
                        <ProtectedRoute>
                          <QuickWizard />
                        </ProtectedRoute>
                      }
                    />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing"
            element={
              <ProtectedRoute>
                <Billing />
              </ProtectedRoute>
            }
          />
                    <Route
                      path="/letters"
                      element={
                        <ProtectedRoute>
                          <Letters />
                        </ProtectedRoute>
                      }
                    />
                                        <Route
                                          path="/wrapped"
                                          element={
                                            <ProtectedRoute>
                                              <Wrapped />
                                            </ProtectedRoute>
                                          }
                                        />
                                        <Route
                                          path="/wrapped/:year"
                                          element={
                                            <ProtectedRoute>
                                              <Wrapped />
                                            </ProtectedRoute>
                                          }
                                        />
                                                                                <Route
                                                                                  path="/future-letter"
                                                                                  element={
                                                                                    <ProtectedRoute>
                                                                                      <FutureLetter />
                                                                                    </ProtectedRoute>
                                                                                  }
                                                                                />
                                                                                <Route
                                                                                  path="/legacy-plan"
                                                                                  element={
                                                                                    <ProtectedRoute>
                                                                                      <LegacyPlan />
                                                                                    </ProtectedRoute>
                                                                                  }
                                                                                />
                                                                                <Route
                                                                                  path="/story-artifacts"
                                                                                  element={
                                                                                    <ProtectedRoute>
                                                                                      <StoryArtifact />
                                                                                    </ProtectedRoute>
                                                                                  }
                                                                                />
                                                                                <Route
                                                                                  path="/life-events"
                                                                                  element={
                                                                                    <ProtectedRoute>
                                                                                      <LifeEvents />
                                                                                    </ProtectedRoute>
                                                                                  }
                                                                                />
                                                                                                                                                                <Route
                                                                                                                                                                  path="/recipient-experience"
                                                                                                                                                                  element={
                                                                                                                                                                    <ProtectedRoute>
                                                                                                                                                                      <RecipientExperience />
                                                                                                                                                                    </ProtectedRoute>
                                                                                                                                                                  }
                                                                                                                                                                />

                                                                                                    <Route
                                                                                                      path="/challenges"
                                                                                                      element={
                                                                                                        <ProtectedRoute>
                                                                                                          <Challenges />
                                                                                                        </ProtectedRoute>
                                                                                                      }
                                                                                                    />
                                                                                                    <Route
                                                                                                      path="/gift-subscriptions"
                                                                                                      element={
                                                                                                        <ProtectedRoute>
                                                                                                          <GiftSubscriptions />
                                                                                                        </ProtectedRoute>
                                                                                                      }
                                                                                                    />
                                                                                                    <Route
                                                                                                      path="/memorials"
                                                                                                      element={
                                                                                                        <ProtectedRoute>
                                                                                                          <Memorials />
                                                                                                        </ProtectedRoute>
                                                                                                      }
                                                                                                    />
                                                                                                    <Route
                                                                                                      path="/milestones"
                                                                                                      element={
                                                                                                        <ProtectedRoute>
                                                                                                          <Milestones />
                                                                                                        </ProtectedRoute>
                                                                                                      }
                                                                                                    />
                                                                                                    <Route
                                                                                                      path="/memory-cards"
                                                                                                      element={<ProtectedRoute><MemoryCards /></ProtectedRoute>}
                                                                                                    />

                                                                                                    {/* Heirloom v2 Protected Routes */}
          <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
          <Route path="/help" element={<ProtectedRoute><HelpSupport /></ProtectedRoute>} />
          <Route path="/inbox" element={<ProtectedRoute><Inbox /></ProtectedRoute>} />
          <Route path="/search" element={<ProtectedRoute><SearchPage /></ProtectedRoute>} />
          <Route path="/export" element={<ProtectedRoute><ExportPage /></ProtectedRoute>} />
          <Route path="/qa" element={<Navigate to="/ask" replace />} />
          <Route path="/invite" element={<ProtectedRoute><InviteCard /></ProtectedRoute>} />
          <Route path="/interview" element={<ProtectedRoute><InterviewMode /></ProtectedRoute>} />
          <Route path="/time-capsules" element={<ProtectedRoute><TimeCapsulePage /></ProtectedRoute>} />
          <Route path="/memory-map" element={<ProtectedRoute><MemoryMap /></ProtectedRoute>} />
          <Route path="/book-builder" element={<ProtectedRoute><BookBuilder /></ProtectedRoute>} />
          <Route path="/book-builder/success" element={<BookSuccess />} />
          <Route path="/family-feed" element={<ProtectedRoute><FamilyFeed /></ProtectedRoute>} />
          <Route path="/on-this-day" element={<ProtectedRoute><OnThisDay /></ProtectedRoute>} />
          <Route path="/gift-a-memory" element={<ProtectedRoute><GiftAMemory /></ProtectedRoute>} />
          <Route path="/threads" element={<ProtectedRoute><ThreadsIndex /></ProtectedRoute>} />
          <Route path="/threads/:id" element={<ProtectedRoute><ThreadDetail /></ProtectedRoute>} />
          <Route path="/threads/:id/compose" element={<ProtectedRoute><ThreadCompose /></ProtectedRoute>} />
          <Route path="/letters/new" element={<Navigate to="/compose" replace />} />

                                                                                                                                                                {/* Admin routes */}
          <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin/dashboard" element={<AdminRoute><AdminDashboard /></AdminRoute>} />

          {/* The Loom — the live marketing + canonical design system.
              AI as invisible shuttle. Marketing is mounted at / (above);
              the eight-screen demo lives here. */}
          <Route path="/loom" element={<LoomThreshold />} />
          {/* The first-run ceremony — unguarded so both a fresh signup (authed)
              and an anonymous visitor can experience it; it hands off into
              /onboarding or /signup at the end. */}
          <Route path="/begin" element={<FirstThread />} />
          <Route path="/loom/today" element={<ProtectedRoute><Today /></ProtectedRoute>} />
          <Route path="/loom/pwa"   element={<Descent />} />
          <Route path="/loom/surface" element={<PwaHome />} />
          <Route path="/loom/index" element={<ProtectedRoute><LoomIndex /></ProtectedRoute>} />
          <Route path="/loom/weft" element={<Navigate to="/loom/pwa" replace />} />
          <Route path="/loom/compose" element={<Navigate to="/compose" replace />} />
          <Route path="/loom/tied" element={<ProtectedRoute><LoomTiedOff /></ProtectedRoute>} />
          <Route path="/loom/unlock" element={<ProtectedRoute><LoomUnlock /></ProtectedRoute>} />
          <Route path="/loom/read" element={<ProtectedRoute><LoomReadingRoom /></ProtectedRoute>} />
          <Route path="/loom/kin" element={<ProtectedRoute><LoomConstellation /></ProtectedRoute>} />
          <Route path="/loom/colour" element={<ProtectedRoute><ColourOfUs /></ProtectedRoute>} />
          <Route path="/loom/marketing" element={<LoomMarketing />} />
          <Route path="/loom/letter" element={<ProtectedRoute><LoomLetterRoom /></ProtectedRoute>} />
          <Route path="/loom/voice" element={<ProtectedRoute><LoomVoiceRoom /></ProtectedRoute>} />
          <Route path="/loom/profile" element={<ProtectedRoute><LoomProfile /></ProtectedRoute>} />
          {/* Legacy letter editor folded into the unified composer (one composer, choose delivery) */}
          <Route path="/loom/compose-letter" element={<Navigate to="/compose" replace />} />

          {/* The older archive's door. OneProduct opens it and sends the member in. */}
          <Route path="/archive" element={<Navigate to="/loom" replace />} />

          {/* Catch all - 404 page */}
          <Route path="*" element={<NotFound />} />
          </Routes>
          </OneProduct>
          </OfflineGate>
          </WovenPassage>
          <BottomNav />
          </LoomShellRoot>
          </MotionConfig>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
    </HelmetProvider>
  );
}
