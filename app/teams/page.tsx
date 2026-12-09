import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import WorkspaceShell from "../components/WorkspaceShell";
import TeamsManager from "./TeamsManager";

export default async function TeamsPage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect("/login");
  }

  if (user.role !== "hr" && user.role !== "manager") {
    redirect("/");
  }

  return (
    <WorkspaceShell
      email={user.email}
      role={user.role}
      activePage="teams"
    >
      <div className="teams-page">
        <div className="teams-wrap">
          <header className="teams-header">
            <div>
              <p className="directory-eyebrow">Workspace management</p>
              <h1>Team management</h1>
              <p className="teams-subtitle">
                Create teams, assign leaders, and organize your employees.
              </p>
            </div>

            <span className="teams-role-badge">
              {user.role === "hr" ? "HR view" : "Manager view"}
            </span>
          </header>

          <TeamsManager />
        </div>
      </div>
    </WorkspaceShell>
  );
}