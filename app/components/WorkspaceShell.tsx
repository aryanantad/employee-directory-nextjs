
import type { ReactNode } from "react";
import Link from "next/link";
import type { UserRole } from "@/lib/auth";
import ProfilePicture from "./ProfilePicture";
import LogoutButton from "../LogoutButton";
import FloatingAIChat from "./FloatingAIChat";

type WorkspaceShellProps = {
  children: ReactNode;
  email: string;
  role: UserRole;
  activePage:
    | "dashboard"
    | "teams"
    | "onboarding"
    | "attendance"
    | "documents";
};

export default function WorkspaceShell({
  children,
  email,
  role,
  activePage,
}: WorkspaceShellProps) {
  const canViewTeams = role === "hr" || role === "manager";
  const isHR = role === "hr";

  const pageTitle =
    activePage === "dashboard"
      ? "Dashboard"
      : activePage === "teams"
        ? "Team Management"
        : activePage === "onboarding"
          ? "Onboarding"
          : activePage === "attendance"
            ? "Attendance & Leave"
            : "Documents";

  return (
    <div className="directory-layout">
      <aside className="directory-sidebar">
        <Link href="/" className="directory-brand">
          <span className="directory-brand-mark">E</span>
          <span>Employee Directory</span>
        </Link>

        <div className="directory-sidebar-label">Workspace</div>

        <nav className="directory-nav" aria-label="Main navigation">
          <Link
            href="/"
            className={activePage === "dashboard" ? "active" : ""}
            aria-current={activePage === "dashboard" ? "page" : undefined}
          >
            <span>▦</span>
            <span>Dashboard</span>
          </Link>

          <Link
            href="/onboarding"
            className={activePage === "onboarding" ? "active" : ""}
            aria-current={activePage === "onboarding" ? "page" : undefined}
          >
            <span>▤</span>
            <span>Onboarding</span>
          </Link>

          <Link
            href="/attendance"
            className={activePage === "attendance" ? "active" : ""}
            aria-current={activePage === "attendance" ? "page" : undefined}
          >
            <span>◷</span>
            <span>Attendance & Leave</span>
          </Link>

          {canViewTeams && (
            <Link
              href="/teams"
              className={activePage === "teams" ? "active" : ""}
              aria-current={activePage === "teams" ? "page" : undefined}
            >
              <span>♧</span>
              <span>Team Management</span>
            </Link>
          )}

          {isHR && (
            <Link
              href="/documents"
              className={activePage === "documents" ? "active" : ""}
              aria-current={activePage === "documents" ? "page" : undefined}
            >
              <span>▧</span>
              <span>Documents</span>
            </Link>
          )}
        </nav>

        <div className="directory-sidebar-bottom">
          <h3>Account</h3>

          <p className="directory-user-email">{email}</p>

          <p className="permission-note">
            Signed in as: <strong>{role.toUpperCase()}</strong>
          </p>

          <div className="profile-picture-container">
            <ProfilePicture />
          </div>

          <div className="directory-logout">
            <LogoutButton />
          </div>
        </div>
      </aside>

      <main className="directory-main">
        <div className="directory-topbar">
          <div className="directory-breadcrumb">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span>{pageTitle}</span>
          </div>

          <div className="directory-status">Connected</div>
        </div>

        {children}
      </main>

      {/* Floating AI Assistant available on every workspace page */}
      <FloatingAIChat />
    </div>
  );
}
