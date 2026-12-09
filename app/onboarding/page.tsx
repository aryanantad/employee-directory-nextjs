import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import WorkspaceShell from "../components/WorkspaceShell";
import OnboardingManager from "../components/OnboardingManager";

export default async function OnboardingPage() {
  await connection();

  const user = await getAuthenticatedUser();

  if (!user) redirect("/login");

  return (
    <WorkspaceShell
      email={user.email}
      role={user.role}
      activePage="onboarding"
    >
      <section className="directory-header">
        <div>
          <p className="directory-eyebrow">Employee lifecycle</p>
          <h1>Onboarding</h1>
          <p>
            Manage onboarding tasks, submit employee documents,
            and review verification progress.
          </p>
        </div>
      </section>

      <section className="directory-panel">
        <OnboardingManager role={user.role} />
      </section>
    </WorkspaceShell>
  );
}