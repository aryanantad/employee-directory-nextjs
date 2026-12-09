
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import WorkspaceShell from "../components/WorkspaceShell";
import AttendanceLeavePanel from "../components/AttendanceLeavePanel";

export default async function AttendancePage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <WorkspaceShell
      email={user.email}
      role={user.role}
      activePage="attendance"
    >
      <section className="directory-header">
        <div>
          <p className="directory-eyebrow">Workplace management</p>

          <h1>Attendance & Leave</h1>

          <p>
            Track attendance, manage leave requests, and review
            attendance records.
          </p>
        </div>
      </section>

      <section className="directory-panel">
        <AttendanceLeavePanel role={user.role} />
      </section>
    </WorkspaceShell>
  );
}
