
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import WorkspaceShell from "../components/WorkspaceShell";
import HRDocumentManager from "../components/HRDocumentManager";

export default async function DocumentsPage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect("/login");
  }

  // HR-only document management
  if (user.role !== "hr") {
    redirect("/");
  }

  return (
    <WorkspaceShell
      email={user.email}
      role={user.role}
      activePage="documents"
    >
      <section className="directory-header">
        <div>
          <p className="directory-eyebrow">HR workspace</p>
          <h1>Policy & Documents</h1>
          <p>
            Upload, organize, and manage company policies
            and employee documents.
          </p>
        </div>
      </section>

      <section className="directory-panel">
        <HRDocumentManager />
      </section>
    </WorkspaceShell>
  );
}
