import { Route, Switch } from "wouter";
import { Layout } from "@/components/Layout";
import { RequireRole } from "@/components/RequireRole";
import { useAuth } from "@/contexts/AuthContext";
import { STAFF_ROLES, ADMIN_ROLES } from "@/lib/auth-api";
import { Spinner } from "@/components/ui/spinner";
import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import TrackerDashboard from "@/pages/TrackerDashboard";
import Positions from "@/pages/Positions";
import PositionDetail from "@/pages/PositionDetail";
import Submissions from "@/pages/Submissions";
import AllCandidates from "@/pages/AllCandidates";
import UploadCandidateWizard from "@/pages/UploadCandidateWizard";
import SubmissionDetail from "@/pages/SubmissionDetail";
import Lists from "@/pages/Lists";
import Users from "@/pages/Users";
import RoleAccess from "@/pages/RoleAccess";
import AuditLog from "@/pages/AuditLog";
import WorkflowPipeline from "@/pages/WorkflowPipeline";
import Shortlisted from "@/pages/Shortlisted";
import Rejected from "@/pages/Rejected";
import Summary from "@/pages/Summary";
import JdLibrary from "@/pages/JdLibrary";
import Interviews from "@/pages/Interviews";
import FollowUps from "@/pages/FollowUps";
import ScoringModels from "@/pages/ScoringModels";
import Currencies from "@/pages/Currencies";
import Settings from "@/pages/Settings";
import Reports from "@/pages/Reports";
import NotFound from "@/pages/NotFound";

const RECRUITING_MESSAGE = "This is a recruiting screen — Admin manages Users, Lists, and Role Access instead.";
const ADMIN_MESSAGE = "This screen is managed by Admin.";

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b0f14]">
        <Spinner className="size-6 text-[#e7b022]" />
      </div>
    );
  }

  if (!user) {
    return (
      <Switch>
        <Route path="/login" component={Login} />
        <Route component={Landing} />
      </Switch>
    );
  }

  // Every role — admin included — lands on the Executive Dashboard, rendered directly (rather
  // than via a client-side <Redirect>) for both "/" and a stray "/login" visit so there's no
  // intermediate blank frame waiting on a navigation to resolve.
  const home = <TrackerDashboard />;

  return (
    <Layout>
      <Switch>
        <Route path="/">{home}</Route>
        <Route path="/login">{home}</Route>
        <Route path="/positions">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Positions />
          </RequireRole>
        </Route>
        <Route path="/positions/:id">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <PositionDetail />
          </RequireRole>
        </Route>
        <Route path="/candidates">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <AllCandidates />
          </RequireRole>
        </Route>
        <Route path="/candidates/upload">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <UploadCandidateWizard />
          </RequireRole>
        </Route>
        <Route path="/submissions">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Submissions />
          </RequireRole>
        </Route>
        <Route path="/submissions/:id">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <SubmissionDetail />
          </RequireRole>
        </Route>
        <Route path="/shortlisted">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Shortlisted />
          </RequireRole>
        </Route>
        <Route path="/rejected">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Rejected />
          </RequireRole>
        </Route>
        <Route path="/summary">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Summary />
          </RequireRole>
        </Route>
        <Route path="/workflow">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <WorkflowPipeline />
          </RequireRole>
        </Route>
        <Route path="/jd-library">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <JdLibrary />
          </RequireRole>
        </Route>
        <Route path="/interviews">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Interviews />
          </RequireRole>
        </Route>
        <Route path="/follow-ups">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <FollowUps />
          </RequireRole>
        </Route>
        <Route path="/reports">
          <RequireRole roles={STAFF_ROLES} message={RECRUITING_MESSAGE}>
            <Reports />
          </RequireRole>
        </Route>
        <Route path="/users">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <Users />
          </RequireRole>
        </Route>
        <Route path="/lists">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <Lists />
          </RequireRole>
        </Route>
        <Route path="/role-access">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <RoleAccess />
          </RequireRole>
        </Route>
        <Route path="/audit-log">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <AuditLog />
          </RequireRole>
        </Route>
        <Route path="/scoring-models">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <ScoringModels />
          </RequireRole>
        </Route>
        <Route path="/currencies">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <Currencies />
          </RequireRole>
        </Route>
        <Route path="/settings">
          <RequireRole roles={ADMIN_ROLES} message={ADMIN_MESSAGE}>
            <Settings />
          </RequireRole>
        </Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
