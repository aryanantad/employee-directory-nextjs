
"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type OnboardingTask = {
  id: string;
  title: string;
  description?: string | null;
  assignedToRole: string;
  status: string;
  isRequired: boolean;
  sortOrder: number;
  completedAt?: string | null;
};

type OnboardingRecord = {
  id: string;
  employeeId: number;
  status: string;
  startedAt?: string | null;
  completedAt?: string | null;
  employee: {
    id: number;
    name: string;
    email: string;
    role: string;
    department?: string | null;
  };
  tasks: OnboardingTask[];
};

type OnboardingDocument = {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  status: string;
  hrComment?: string | null;
  reviewedAt?: string | null;
  createdAt?: string;
  // These fields are returned by the API for HR users only.
  ocrStatus?: "pending" | "completed" | "failed" | string;
  ocrText?: string | null;
  ocrError?: string | null;
  ocrCompletedAt?: string | null;
};

type OnboardingSubmission = {
  id: string;
  onboardingId: string;
  taskId: string;
  employeeId: number;
  category: string;
  version: number;
  status: string;
  data?: Record<string, unknown> | null;
  employeeComment?: string | null;
  submittedAt: string;
  employee: {
    id: number;
    name: string;
    email: string;
    department?: string | null;
  };
  task: {
    title: string;
  };
  documents: OnboardingDocument[];
};

type SubmissionCategory =
  | "personal_info"
  | "identity_document"
  | "educational_certificate"
  | "offer_letter";

type Props = {
  role: string;
};

const initialPersonalInfo = {
  phoneNumber: "",
  dateOfBirth: "",
  address: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
};

const uploadCategories: {
  category: SubmissionCategory;
  title: string;
  description: string;
  multiple: boolean;
}[] = [
  {
    category: "identity_document",
    title: "Identity documents",
    description: "Upload identity documents such as PDF, JPG, or PNG files.",
    multiple: true,
  },
  {
    category: "educational_certificate",
    title: "Educational certificates",
    description: "Upload your educational certificates.",
    multiple: true,
  },
  {
    category: "offer_letter",
    title: "Offer letter",
    description: "Upload your signed offer letter.",
    multiple: false,
  },
];

export default function OnboardingManager({ role }: Props) {
  const [records, setRecords] = useState<OnboardingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingTask, setUpdatingTask] = useState<string | null>(null);

  const [submissions, setSubmissions] = useState<OnboardingSubmission[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(true);
  const [submissionError, setSubmissionError] = useState("");
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [uploadingCategory, setUploadingCategory] =
    useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [backfillingOCR, setBackfillingOCR] = useState(false);
  const [backfillMessage, setBackfillMessage] = useState("");
  const [reviewComments, setReviewComments] = useState<
    Record<string, string>
  >({});

  const [personalInfo, setPersonalInfo] = useState(initialPersonalInfo);
  const [employeeComment, setEmployeeComment] = useState("");

  const loadOnboarding = useCallback(async () => {
    try {
      setError("");

      const response = await fetch("/api/onboarding", {
        method: "GET",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not load onboarding records.");
      }

      setRecords(data.onboardings ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load onboarding records.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSubmissions = useCallback(async () => {
    setLoadingSubmissions(true);
    setSubmissionError("");

    try {
      const response = await fetch("/api/onboarding/submissions", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error ||
            data.message ||
            "Failed to load onboarding submissions.",
        );
      }

      setSubmissions(data.submissions ?? []);
    } catch (err) {
      setSubmissionError(
        err instanceof Error
          ? err.message
          : "Failed to load onboarding submissions.",
      );
    } finally {
      setLoadingSubmissions(false);
    }
  }, []);

  useEffect(() => {
    loadOnboarding();
    loadSubmissions();
  }, [loadOnboarding, loadSubmissions]);

  async function completeTask(taskId: string) {
    try {
      setUpdatingTask(taskId);
      setError("");

      const response = await fetch("/api/onboarding", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          taskId,
          status: "completed",
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not complete this task.");
      }

      await loadOnboarding();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not complete this task.",
      );
    } finally {
      setUpdatingTask(null);
    }
  }

  async function submitCategory(
    event: FormEvent<HTMLFormElement>,
    category: SubmissionCategory,
  ) {
    event.preventDefault();

    try {
      setUploadingCategory(category);
      setSubmissionError("");
      setSubmissionMessage("");

      const formData = new FormData(event.currentTarget);

      formData.append("category", category);
      formData.append("employeeComment", employeeComment);

      if (category === "personal_info") {
        formData.append("data", JSON.stringify(personalInfo));
      }

      const response = await fetch("/api/onboarding/submissions", {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Could not submit onboarding details.",
        );
      }

      setSubmissionMessage(
        data.message || "Your onboarding information was submitted.",
      );

      setEmployeeComment("");

      if (category === "personal_info") {
        setPersonalInfo(initialPersonalInfo);
      }

      event.currentTarget.reset();

      await Promise.all([loadSubmissions(), loadOnboarding()]);
    } catch (err) {
      setSubmissionError(
        err instanceof Error
          ? err.message
          : "Could not submit onboarding details.",
      );
    } finally {
      setUploadingCategory(null);
    }
  }

  async function runOCRBackfill() {
    try {
      setBackfillingOCR(true);
      setSubmissionError("");
      setSubmissionMessage("");
      setBackfillMessage("");

      const response = await fetch("/api/onboarding/ocr/backfill", {
        method: "POST",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Could not process older onboarding documents.",
        );
      }

      const processed = Number(data.processed ?? 0);
      const completed = Number(data.completed ?? 0);
      const failed = Number(data.failed ?? 0);
      const remaining = Number(data.remaining ?? 0);

      setBackfillMessage(
        `OCR batch finished: ${processed} processed (${completed} completed, ${failed} failed). ${remaining} document(s) still pending.` +
          (remaining > 0 ? " Click the button again to process the next batch." : ""),
      );

      await loadSubmissions();
    } catch (err) {
      setSubmissionError(
        err instanceof Error
          ? err.message
          : "Could not process older onboarding documents.",
      );
    } finally {
      setBackfillingOCR(false);
    }
  }

  async function reviewDocument(
    documentId: string,
    status: "approved" | "changes_requested",
  ) {
    try {
      setReviewingId(documentId);
      setSubmissionError("");
      setSubmissionMessage("");

      const comment = reviewComments[documentId] || "";

      if (status === "changes_requested" && !comment.trim()) {
        throw new Error("Please provide a comment when requesting changes.");
      }

      const response = await fetch(
        `/api/onboarding/documents/${documentId}/review`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
            comment,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Could not review this document.",
        );
      }

      setSubmissionMessage(data.message || "Document review saved.");

      await Promise.all([loadSubmissions(), loadOnboarding()]);
    } catch (err) {
      setSubmissionError(
        err instanceof Error ? err.message : "Could not review this document.",
      );
    } finally {
      setReviewingId(null);
    }
  }

  async function reviewPersonalInfo(
    submissionId: string,
    status: "approved" | "changes_requested",
  ) {
    try {
      setReviewingId(submissionId);
      setSubmissionError("");
      setSubmissionMessage("");

      const comment = reviewComments[submissionId] || "";

      if (status === "changes_requested" && !comment.trim()) {
        throw new Error("Please provide a comment when requesting changes.");
      }

      const response = await fetch(
        `/api/onboarding/submissions/${submissionId}/review`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
            comment,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Could not review personal information.",
        );
      }

      setSubmissionMessage(data.message || "Personal information review saved.");

      await Promise.all([loadSubmissions(), loadOnboarding()]);
    } catch (err) {
      setSubmissionError(
        err instanceof Error
          ? err.message
          : "Could not review personal information.",
      );
    } finally {
      setReviewingId(null);
    }
  }

  function getProgress(tasks: OnboardingTask[]) {
    const requiredTasks = tasks.filter((task) => task.isRequired);

    if (requiredTasks.length === 0) {
      return 0;
    }

    const completedTasks = requiredTasks.filter(
      (task) => task.status === "completed",
    ).length;

    return Math.round((completedTasks / requiredTasks.length) * 100);
  }

  function formatStatus(status: string) {
    switch (status) {
      case "completed":
        return "Completed";
      case "in_progress":
        return "In progress";
      default:
        return "Pending";
    }
  }

  function formatSubmissionStatus(status: string) {
    switch (status) {
      case "approved":
        return "Approved";
      case "changes_requested":
        return "Changes requested";
      case "submitted":
        return "Submitted";
      default:
        return status.replaceAll("_", " ");
    }
  }

  function formatCategory(category: string) {
    switch (category) {
      case "personal_info":
        return "Personal information";
      case "identity_document":
        return "Identity documents";
      case "educational_certificate":
        return "Educational certificates";
      case "offer_letter":
        return "Offer letter";
      default:
        return category.replaceAll("_", " ");
    }
  }

  function renderUploadForm(
    category: SubmissionCategory,
    title: string,
    description: string,
    multiple: boolean,
  ) {
    const isUploading = uploadingCategory === category;

    return (
      <form
        key={category}
        onSubmit={(event) => void submitCategory(event, category)}
        style={{
          border: "1px solid #e5e7eb",
          borderRadius: 10,
          padding: 16,
          display: "grid",
          gap: 10,
        }}
      >
        <h4 style={{ margin: 0 }}>{title}</h4>
        <p style={{ margin: 0, color: "#667085", fontSize: 13 }}>
          {description}
        </p>

        <input
          type="file"
          name="files"
          accept=".pdf,.jpg,.jpeg,.png"
          multiple={multiple}
          required
          disabled={isUploading}
        />

        <p style={{ margin: 0, color: "#667085", fontSize: 12 }}>
          Accepted formats: PDF, JPG, PNG. Maximum file size: 10 MB per file.
          {multiple ? " You can select multiple files." : ""}
        </p>

        <button
          type="submit"
          disabled={isUploading}
          style={{
            justifySelf: "start",
            padding: "9px 14px",
            border: 0,
            borderRadius: 7,
            background: "#1570ef",
            color: "#fff",
            cursor: isUploading ? "wait" : "pointer",
            opacity: isUploading ? 0.6 : 1,
          }}
        >
          {isUploading ? "Uploading..." : "Submit documents"}
        </button>
      </form>
    );
  }

  return (
    <section id="onboarding" className="directory-panel">
      <div className="directory-panel-header">
        <div>
          <span className="directory-panel-label">New employee journey</span>
          <h2>Employee Onboarding</h2>
          <p>
            Track onboarding checklists, complete assigned tasks, and monitor
            progress.
          </p>
        </div>
      </div>

      {loading && <p>Loading onboarding records...</p>}

      {!loading && error && (
        <div role="alert" style={{ color: "#b42318", marginBottom: 16 }}>
          {error}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadOnboarding();
            }}
            style={{ marginLeft: 12 }}
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && records.length === 0 && (
        <p>
          No onboarding records are available yet. New employee checklists will
          appear here after an employee is created.
        </p>
      )}

      <div style={{ display: "grid", gap: 18 }}>
        {records.map((record) => {
          const progress = getProgress(record.tasks);

          return (
            <article
              key={record.id}
              style={{
                border: "1px solid #e5e7eb",
                borderRadius: 12,
                padding: 18,
                background: "#fff",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <h3 style={{ margin: "0 0 5px" }}>
                    {record.employee.name}
                  </h3>
                  <p style={{ margin: 0, color: "#667085" }}>
                    {record.employee.email}
                  </p>
                  <p style={{ margin: "5px 0 0", color: "#667085" }}>
                    {record.employee.department || "Department not specified"}
                    {" Â· "}
                    {record.employee.role}
                  </p>
                </div>

                <span
                  style={{
                    padding: "5px 10px",
                    borderRadius: 20,
                    background:
                      record.status === "completed" ? "#dcfae6" : "#f2f4f7",
                    color:
                      record.status === "completed" ? "#067647" : "#344054",
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {formatStatus(record.status)}
                </span>
              </div>

              <div style={{ marginTop: 18 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: 7,
                    fontSize: 13,
                  }}
                >
                  <strong>Required task progress</strong>
                  <span>{progress}%</span>
                </div>

                <div
                  style={{
                    height: 8,
                    borderRadius: 10,
                    background: "#eaecf0",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${progress}%`,
                      background: "#1570ef",
                      borderRadius: 10,
                      transition: "width 0.2s ease",
                    }}
                  />
                </div>
              </div>

              <div style={{ marginTop: 18, display: "grid", gap: 12 }}>
                {record.tasks.map((task) => {
                  const canComplete =
                    task.status !== "completed" &&
                    task.assignedToRole === role;

                  return (
                    <div
                      key={task.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        paddingTop: 12,
                        borderTop: "1px solid #eaecf0",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            color:
                              task.status === "completed"
                                ? "#667085"
                                : "#101828",
                          }}
                        >
                          {task.status === "completed" ? "âœ“ " : ""}
                          {task.title}
                          {!task.isRequired && (
                            <span
                              style={{
                                marginLeft: 7,
                                fontSize: 12,
                                color: "#667085",
                                fontWeight: 400,
                              }}
                            >
                              Optional
                            </span>
                          )}
                        </div>

                        {task.description && (
                          <p
                            style={{
                              margin: "4px 0",
                              fontSize: 13,
                              color: "#667085",
                            }}
                          >
                            {task.description}
                          </p>
                        )}

                        <span style={{ fontSize: 12, color: "#667085" }}>
                          Assigned to: {task.assignedToRole.toUpperCase()}
                        </span>
                      </div>

                      <div style={{ flexShrink: 0 }}>
                        {task.status === "completed" ? (
                          <span
                            style={{
                              color: "#067647",
                              fontSize: 13,
                              fontWeight: 600,
                            }}
                          >
                            Completed
                          </span>
                        ) : canComplete ? (
                          <button
                            type="button"
                            disabled={updatingTask === task.id}
                            onClick={() => void completeTask(task.id)}
                            style={{
                              padding: "8px 12px",
                              border: 0,
                              borderRadius: 7,
                              background: "#1570ef",
                              color: "#fff",
                              cursor:
                                updatingTask === task.id ? "wait" : "pointer",
                              opacity: updatingTask === task.id ? 0.6 : 1,
                            }}
                          >
                            {updatingTask === task.id ? "Saving..." : "Complete"}
                          </button>
                        ) : (
                          <span
                            style={{
                              color: "#667085",
                              fontSize: 12,
                            }}
                          >
                            Awaiting {task.assignedToRole}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>

      {role === "employee" && !(records.length > 0 && records.every((record) => record.status === "completed")) && (
        <div style={{ marginTop: 28, display: "grid", gap: 18 }}>
          <div>
            <h3>Submit onboarding information and documents</h3>
            <p style={{ color: "#667085", fontSize: 14 }}>
              Complete your personal information and upload the requested
              documents for HR verification.
            </p>
          </div>

          <form
            onSubmit={(event) => void submitCategory(event, "personal_info")}
            style={{
              border: "1px solid #e5e7eb",
              borderRadius: 10,
              padding: 16,
              display: "grid",
              gap: 12,
            }}
          >
            <h4 style={{ margin: 0 }}>Personal information</h4>

            <label>
              Phone number
              <input
                type="tel"
                value={personalInfo.phoneNumber}
                onChange={(event) =>
                  setPersonalInfo((current) => ({
                    ...current,
                    phoneNumber: event.target.value,
                  }))
                }
                required
                style={{
                  display: "block",
                  width: "100%",
                  padding: 9,
                  marginTop: 5,
                  border: "1px solid #d0d5dd",
                  borderRadius: 6,
                }}
              />
            </label>

            <label>
              Date of birth
              <input
                type="date"
                value={personalInfo.dateOfBirth}
                onChange={(event) =>
                  setPersonalInfo((current) => ({
                    ...current,
                    dateOfBirth: event.target.value,
                  }))
                }
                required
                style={{
                  display: "block",
                  width: "100%",
                  padding: 9,
                  marginTop: 5,
                  border: "1px solid #d0d5dd",
                  borderRadius: 6,
                }}
              />
            </label>

            <label>
              Address
              <textarea
                value={personalInfo.address}
                onChange={(event) =>
                  setPersonalInfo((current) => ({
                    ...current,
                    address: event.target.value,
                  }))
                }
                required
                rows={3}
                style={{
                  display: "block",
                  width: "100%",
                  padding: 9,
                  marginTop: 5,
                  border: "1px solid #d0d5dd",
                  borderRadius: 6,
                }}
              />
            </label>

            <label>
              Emergency contact name
              <input
                type="text"
                value={personalInfo.emergencyContactName}
                onChange={(event) =>
                  setPersonalInfo((current) => ({
                    ...current,
                    emergencyContactName: event.target.value,
                  }))
                }
                required
                style={{
                  display: "block",
                  width: "100%",
                  padding: 9,
                  marginTop: 5,
                  border: "1px solid #d0d5dd",
                  borderRadius: 6,
                }}
              />
            </label>

            <label>
              Emergency contact phone
              <input
                type="tel"
                value={personalInfo.emergencyContactPhone}
                onChange={(event) =>
                  setPersonalInfo((current) => ({
                    ...current,
                    emergencyContactPhone: event.target.value,
                  }))
                }
                required
                style={{
                  display: "block",
                  width: "100%",
                  padding: 9,
                  marginTop: 5,
                  border: "1px solid #d0d5dd",
                  borderRadius: 6,
                }}
              />
            </label>

            <label>
              Comment for HR (optional)
              <textarea
                value={employeeComment}
                onChange={(event) => setEmployeeComment(event.target.value)}
                rows={2}
                style={{
                  display: "block",
                  width: "100%",
                  padding: 9,
                  marginTop: 5,
                  border: "1px solid #d0d5dd",
                  borderRadius: 6,
                }}
              />
            </label>

            <button
              type="submit"
              disabled={uploadingCategory === "personal_info"}
              style={{
                justifySelf: "start",
                padding: "9px 14px",
                border: 0,
                borderRadius: 7,
                background: "#1570ef",
                color: "#fff",
                cursor: "pointer",
                opacity: uploadingCategory === "personal_info" ? 0.6 : 1,
              }}
            >
              {uploadingCategory === "personal_info"
                ? "Submitting..."
                : "Submit personal information"}
            </button>
          </form>

          {uploadCategories.map((item) =>
            renderUploadForm(
              item.category,
              item.title,
              item.description,
              item.multiple,
            ),
          )}
        </div>
      )}

      <div style={{ marginTop: 28 }}>
        <h3>Onboarding submissions</h3>
        <p style={{ color: "#667085", fontSize: 14 }}>
          {role === "hr"
            ? "Review employee information and uploaded documents."
            : "Track your submitted information and document review status."}
        </p>

        {role === "hr" && (
          <div style={{ marginBottom: 16, display: "grid", gap: 8 }}>
            <button
              type="button"
              onClick={() => void runOCRBackfill()}
              disabled={backfillingOCR}
              style={{
                justifySelf: "start",
                padding: "9px 14px",
                border: 0,
                borderRadius: 7,
                background: "#1570ef",
                color: "#fff",
                cursor: backfillingOCR ? "wait" : "pointer",
                opacity: backfillingOCR ? 0.6 : 1,
              }}
            >
              {backfillingOCR ? "Processing OCR batch..." : "Process older documents with OCR"}
            </button>
            <p style={{ margin: 0, color: "#667085", fontSize: 12 }}>
              Processes up to 10 older pending documents per click. Existing document files and HR review decisions are not changed.
            </p>
            {backfillMessage && (
              <p role="status" style={{ margin: 0, color: "#067647", fontSize: 13 }}>
                {backfillMessage}
              </p>
            )}
          </div>
        )}

        {submissionMessage && (
          <p role="status" style={{ color: "#067647", marginBottom: 12 }}>
            {submissionMessage}
          </p>
        )}

        {submissionError && (
          <div role="alert" style={{ color: "#b42318", marginBottom: 12 }}>
            {submissionError}
            <button
              type="button"
              onClick={() => {
                void loadSubmissions();
              }}
              style={{ marginLeft: 12 }}
            >
              Retry
            </button>
          </div>
        )}

        {loadingSubmissions && <p>Loading submissions...</p>}

        {!loadingSubmissions &&
          !submissionError &&
          submissions.length === 0 && (
            <p>No onboarding submissions have been received yet.</p>
          )}

        <div style={{ display: "grid", gap: 16 }}>
          {submissions.map((submission) => (
            <article
              key={submission.id}
              style={{
                border: "1px solid #e5e7eb",
                borderRadius: 10,
                padding: 16,
                background: "#fff",
                display: "grid",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <h4 style={{ margin: "0 0 5px" }}>
                    {formatCategory(submission.category)}
                  </h4>
                  {role === "hr" && (
                    <p style={{ margin: 0, color: "#667085", fontSize: 13 }}>
                      {submission.employee.name} Â· {submission.employee.email}
                    </p>
                  )}
                  <p style={{ margin: "5px 0 0", color: "#667085", fontSize: 12 }}>
                    Version {submission.version} Â·{" "}
                    {new Date(submission.submittedAt).toLocaleString()}
                  </p>
                </div>

                <span
                  style={{
                    alignSelf: "flex-start",
                    padding: "5px 10px",
                    borderRadius: 20,
                    background:
                      submission.status === "approved"
                        ? "#dcfae6"
                        : submission.status === "changes_requested"
                          ? "#fef0c7"
                          : "#f2f4f7",
                    color:
                      submission.status === "approved"
                        ? "#067647"
                        : submission.status === "changes_requested"
                          ? "#93370d"
                          : "#344054",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  {formatSubmissionStatus(submission.status)}
                </span>
              </div>

              {submission.category === "personal_info" &&
                submission.data && (
                  <div
                    style={{
                      background: "#f9fafb",
                      borderRadius: 8,
                      padding: 12,
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>
                      Submitted personal information
                    </strong>
                    <div
                      style={{
                        display: "grid",
                        gap: 7,
                        marginTop: 10,
                        fontSize: 13,
                      }}
                    >
                      {Object.entries(submission.data).map(([key, value]) => (
                        <div key={key}>
                          <strong>
                            {key
                              .replace(/([A-Z])/g, " $1")
                              .replace(/^./, (letter) => letter.toUpperCase())}
                            :{" "}
                          </strong>
                          {String(value ?? "")}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {submission.employeeComment && (
                <p
                  style={{
                    margin: 0,
                    fontSize: 13,
                    color: "#475467",
                  }}
                >
                  <strong>Comment / feedback: </strong>
                  {submission.employeeComment}
                </p>
              )}

              {submission.documents.length > 0 && (
                <div style={{ display: "grid", gap: 10 }}>
                  <strong style={{ fontSize: 13 }}>Uploaded documents</strong>

                  {submission.documents.map((document) => (
                    <div
                      key={document.id}
                      style={{
                        borderTop: "1px solid #eaecf0",
                        paddingTop: 10,
                        display: "grid",
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <a
                            href={`/api/onboarding/documents/${document.id}/download`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: "#1570ef", fontWeight: 600 }}
                          >
                            {document.originalFilename}
                          </a>
                          <p
                            style={{
                              margin: "4px 0 0",
                              color: "#667085",
                              fontSize: 12,
                            }}
                          >
                            {(document.fileSize / 1024).toFixed(1)} KB Â·{" "}
                            {document.mimeType}
                          </p>
                        </div>

                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color:
                              document.status === "approved"
                                ? "#067647"
                                : document.status === "changes_requested"
                                  ? "#b54708"
                                  : "#475467",
                          }}
                        >
                          {formatSubmissionStatus(document.status)}
                        </span>
                      </div>

                      {document.hrComment && (
                        <p
                          style={{
                            margin: 0,
                            color: "#b54708",
                            fontSize: 13,
                          }}
                        >
                          <strong>HR feedback: </strong>
                          {document.hrComment}
                        </p>
                      )}

                      {role === "hr" && (
                        <div
                          style={{
                            border: "1px solid #d0d5dd",
                            borderRadius: 8,
                            padding: 12,
                            background: "#f9fafb",
                            display: "grid",
                            gap: 8,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <strong style={{ fontSize: 13 }}>
                              OCR text extraction
                            </strong>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 600,
                                color:
                                  document.ocrStatus === "completed"
                                    ? "#067647"
                                    : document.ocrStatus === "failed"
                                      ? "#b42318"
                                      : "#475467",
                              }}
                            >
                              {document.ocrStatus === "completed"
                                ? "Completed"
                                : document.ocrStatus === "failed"
                                  ? "Failed"
                                  : "Pending"}
                            </span>
                          </div>

                          {document.ocrStatus === "completed" &&
                            document.ocrText && (
                              <pre
                                style={{
                                  margin: 0,
                                  padding: 10,
                                  maxHeight: 280,
                                  overflow: "auto",
                                  whiteSpace: "pre-wrap",
                                  overflowWrap: "anywhere",
                                  borderRadius: 6,
                                  background: "#fff",
                                  border: "1px solid #eaecf0",
                                  color: "#344054",
                                  fontSize: 12,
                                  lineHeight: 1.5,
                                  fontFamily: "inherit",
                                }}
                              >
                                {document.ocrText}
                              </pre>
                            )}

                          {document.ocrStatus === "completed" &&
                            !document.ocrText && (
                              <p
                                style={{
                                  margin: 0,
                                  color: "#667085",
                                  fontSize: 12,
                                }}
                              >
                                OCR completed, but no readable text was found.
                              </p>
                            )}

                          {document.ocrStatus === "failed" && (
                            <p
                              role="status"
                              style={{
                                margin: 0,
                                color: "#b42318",
                                fontSize: 12,
                              }}
                            >
                              {document.ocrError ||
                                "Text extraction could not be completed."}
                            </p>
                          )}

                          {(document.ocrStatus === "pending" ||
                            !document.ocrStatus) && (
                            <p
                              style={{
                                margin: 0,
                                color: "#667085",
                                fontSize: 12,
                              }}
                            >
                              OCR results are not available for this document
                              yet. Documents uploaded before OCR was added need
                              to be processed separately.
                            </p>
                          )}

                          {document.ocrCompletedAt && (
                            <span
                              style={{
                                color: "#667085",
                                fontSize: 11,
                              }}
                            >
                              Processed:{" "}
                              {new Date(
                                document.ocrCompletedAt,
                              ).toLocaleString()}
                            </span>
                          )}

                          <p
                            style={{
                              margin: 0,
                              color: "#667085",
                              fontSize: 11,
                            }}
                          >
                            OCR is an assistive tool only. Please compare the
                            extracted text with the original document before
                            making an approval decision.
                          </p>
                        </div>
                      )}

                      {role === "hr" && document.status === "submitted" && (
                        <div style={{ display: "grid", gap: 8 }}>
                          <textarea
                            value={reviewComments[document.id] || ""}
                            onChange={(event) =>
                              setReviewComments((current) => ({
                                ...current,
                                [document.id]: event.target.value,
                              }))
                            }
                            placeholder="Enter feedback if changes are required..."
                            rows={2}
                            style={{
                              width: "100%",
                              padding: 9,
                              border: "1px solid #d0d5dd",
                              borderRadius: 6,
                            }}
                          />

                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              disabled={reviewingId === document.id}
                              onClick={() =>
                                void reviewDocument(document.id, "approved")
                              }
                              style={{
                                padding: "8px 12px",
                                border: 0,
                                borderRadius: 7,
                                background: "#067647",
                                color: "#fff",
                                cursor: "pointer",
                              }}
                            >
                              {reviewingId === document.id
                                ? "Saving..."
                                : "Approve"}
                            </button>

                            <button
                              type="button"
                              disabled={reviewingId === document.id}
                              onClick={() =>
                                void reviewDocument(
                                  document.id,
                                  "changes_requested",
                                )
                              }
                              style={{
                                padding: "8px 12px",
                                border: 0,
                                borderRadius: 7,
                                background: "#b54708",
                                color: "#fff",
                                cursor: "pointer",
                              }}
                            >
                              Request changes
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {role === "hr" &&
                submission.category === "personal_info" &&
                submission.status === "submitted" && (
                  <div style={{ display: "grid", gap: 8 }}>
                    <textarea
                      value={reviewComments[submission.id] || ""}
                      onChange={(event) =>
                        setReviewComments((current) => ({
                          ...current,
                          [submission.id]: event.target.value,
                        }))
                      }
                      placeholder="Enter feedback if changes are required..."
                      rows={2}
                      style={{
                        width: "100%",
                        padding: 9,
                        border: "1px solid #d0d5dd",
                        borderRadius: 6,
                      }}
                    />

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        disabled={reviewingId === submission.id}
                        onClick={() =>
                          void reviewPersonalInfo(submission.id, "approved")
                        }
                        style={{
                          padding: "8px 12px",
                          border: 0,
                          borderRadius: 7,
                          background: "#067647",
                          color: "#fff",
                          cursor: "pointer",
                        }}
                      >
                        {reviewingId === submission.id
                          ? "Saving..."
                          : "Approve information"}
                      </button>

                      <button
                        type="button"
                        disabled={reviewingId === submission.id}
                        onClick={() =>
                          void reviewPersonalInfo(
                            submission.id,
                            "changes_requested",
                          )
                        }
                        style={{
                          padding: "8px 12px",
                          border: 0,
                          borderRadius: 7,
                          background: "#b54708",
                          color: "#fff",
                          cursor: "pointer",
                        }}
                      >
                        Request changes
                      </button>
                    </div>
                  </div>
                )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

