"use client";

import { useEffect, useState, FormEvent } from "react";

type PolicyDocument = {
  id: number;
  title: string;
  original_filename: string;
  uploaded_by: string;
  allowed_roles: string[];
  is_active: boolean;
  created_at: string;
};

const ROLES = ["employee", "manager", "hr"];

export default function HRDocumentManager() {
  const [documents, setDocuments] = useState<PolicyDocument[]>([]);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [allowedRoles, setAllowedRoles] = useState<string[]>(ROLES);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadDocuments() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/ai/documents", {
        method: "GET",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not load documents.");
      }

      setDocuments(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load documents."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDocuments();
  }, []);

  function toggleRole(role: string) {
    setAllowedRoles((current) =>
      current.includes(role)
        ? current.filter((item) => item !== role)
        : [...current, role]
    );
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Keep a reference to the form. event.currentTarget is cleared
    // by React once the awaited request below finishes.
    const form = event.currentTarget;

    setMessage("");
    setError("");

    if (!file) {
      setError("Please select a PDF or TXT file.");
      return;
    }

    if (allowedRoles.length === 0) {
      setError("Select at least one access role.");
      return;
    }

    const formData = new FormData();

    formData.append("file", file);
    formData.append("title", title.trim());

    allowedRoles.forEach((role) => {
      formData.append("allowed_roles", role);
    });

    setUploading(true);

    try {
      const response = await fetch("/api/ai/documents", {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Document upload failed.");
      }

      setMessage(data.message || "Document uploaded successfully.");
      setTitle("");
      setFile(null);

      form.reset();

      await loadDocuments();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Document upload failed."
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleDeactivate(documentId: number) {
    const confirmed = window.confirm(
      "Are you sure you want to deactivate this document? The AI assistant will no longer use it."
    );

    if (!confirmed) return;

    setMessage("");
    setError("");

    try {
      const response = await fetch(
        `/api/ai/documents/${documentId}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not deactivate document.");
      }

      setMessage(data.message || "Document deactivated successfully.");
      await loadDocuments();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not deactivate document."
      );
    }
  }

  return (
    <section id="policy-documents" className="directory-panel">
      <div className="directory-panel-header">
        <div>
          <span className="directory-panel-label">HR management</span>
          <h2>Policy Documents</h2>
          <p>
            Upload company policies and control which roles can access them
            through the AI assistant.
          </p>
        </div>

        <div className="doc-header-actions">
          <span className="employee-list-count">
            {documents.length}{" "}
            {documents.length === 1 ? "document" : "documents"}
          </span>

          <button
            type="button"
            onClick={loadDocuments}
            disabled={loading}
            className="btn btn-outline btn-sm"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {message && (
        <p role="status" className="employee-list-success doc-alert">
          {message}
        </p>
      )}

      {error && (
        <p role="alert" className="employee-list-error doc-alert">
          {error}
        </p>
      )}

      <form onSubmit={handleUpload} className="doc-form">
        <div className="doc-field">
          <label htmlFor="policy-title">Document title</label>
          <input
            id="policy-title"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Company Leave Policy"
            maxLength={200}
            required
          />
        </div>

        <div className="doc-field">
          <label htmlFor="policy-file">Policy file (PDF or TXT)</label>
          <input
            id="policy-file"
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            onChange={(event) =>
              setFile(event.target.files?.[0] || null)
            }
            required
          />
          <small className="doc-hint">Maximum file size: 10 MB.</small>
        </div>

        <fieldset className="doc-roles">
          <legend>Allow these roles to access this document</legend>

          <div className="doc-role-options">
            {ROLES.map((role) => (
              <label key={role} className="doc-role">
                <input
                  type="checkbox"
                  checked={allowedRoles.includes(role)}
                  onChange={() => toggleRole(role)}
                />
                <span>
                  {role.charAt(0).toUpperCase() + role.slice(1)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={uploading}
          className="btn doc-submit"
        >
          {uploading && <span className="login-spinner" />}
          {uploading ? "Uploading and indexing..." : "Upload Policy"}
        </button>
      </form>

      <div className="doc-list-head">
        <h3>Uploaded Documents</h3>
      </div>

      {loading && documents.length === 0 && (
        <p className="doc-empty">Loading documents...</p>
      )}

      {!loading && documents.length === 0 && (
        <p className="doc-empty">
          No policy documents have been uploaded yet.
        </p>
      )}

      <div className="doc-list">
        {documents.map((document) => (
          <article
            key={document.id}
            className={`doc-item ${document.is_active ? "" : "inactive"}`}
          >
            <span className="doc-item-icon" aria-hidden="true">
              {(document.original_filename.split(".").pop() || "DOC")
                .slice(0, 4)
                .toUpperCase()}
            </span>

            <div className="doc-item-main">
              <h4>{document.title}</h4>

              <p className="doc-meta">File: {document.original_filename}</p>
              <p className="doc-meta">Uploaded by: {document.uploaded_by}</p>
              <p className="doc-meta">
                Uploaded: {new Date(document.created_at).toLocaleString()}
              </p>

              <div className="doc-tags">
                <span className="doc-meta">Allowed roles:</span>

                {document.allowed_roles.map((role) => (
                  <span key={role} className={`pill pill-${role}`}>
                    {role}
                  </span>
                ))}

                <span
                  className={`pill ${
                    document.is_active ? "pill-success" : ""
                  }`}
                >
                  {document.is_active ? "Active" : "Inactive"}
                </span>
              </div>
            </div>

            {document.is_active && (
              <div className="doc-item-action">
                <button
                  type="button"
                  onClick={() => handleDeactivate(document.id)}
                  className="btn btn-danger btn-sm"
                >
                  Deactivate
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
