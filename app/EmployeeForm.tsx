
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const AUTH_API = "http://localhost:4001/api/auth";

export default function EmployeeForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [accessRole, setAccessRole] = useState("employee");
  const [department, setDepartment] = useState("");
  const [joiningDate, setJoiningDate] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [gender, setGender] = useState("");
  const [managerId, setManagerId] = useState("");

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingPermission, setCheckingPermission] = useState(true);
  const [canAddEmployee, setCanAddEmployee] = useState(false);

  const router = useRouter();

  useEffect(() => {
    async function checkPermission() {
      try {
        const response = await fetch(`${AUTH_API}/me`, {
          credentials: "include",
          cache: "no-store",
        });

        const data = await response.json();

        if (!response.ok) {
          setCanAddEmployee(false);
          setError(data.message || "Please log in again.");
          return;
        }

        const currentRole = data.user?.role ?? data.role;

        setCanAddEmployee(currentRole === "hr");

        if (currentRole !== "hr") {
          setError("Only HR can add employees.");
        }
      } catch {
        setCanAddEmployee(false);
        setError("Could not verify your application permissions.");
      } finally {
        setCheckingPermission(false);
      }
    }

    void checkPermission();
  }, []);

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!canAddEmployee) {
      setError("Only HR can add employees.");
      return;
    }

    setMessage("");
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/employees", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          role: role.trim(),
          accessRole,
          department: department.trim() || null,
          joiningDate: joiningDate || null,
          phoneNumber: phoneNumber.trim() || null,
          gender: gender || null,
          managerId: managerId ? Number(managerId) : null,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not add employee.");
      }

      setName("");
      setEmail("");
      setRole("");
      setAccessRole("employee");
      setDepartment("");
      setJoiningDate("");
      setPhoneNumber("");
      setGender("");
      setManagerId("");

      setMessage(
        "Employee created successfully and onboarding checklist generated."
      );

      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while adding the employee."
      );
    } finally {
      setLoading(false);
    }
  }

  if (checkingPermission) {
    return <p>Checking your permissions...</p>;
  }

  if (!canAddEmployee) {
    return (
      <section className="employee-form-section">
        <h2 className="section-title">Add New Employee</h2>
        <p className="employee-list-error" role="alert">
          {error || "You do not have permission to add employees."}
        </p>
      </section>
    );
  }

  return (
    <section className="employee-form-section">
      <form onSubmit={handleSubmit}>
        <h2 className="section-title">Add New Employee</h2>

        <h3>Personal Information</h3>

        <input
          type="text"
          placeholder="Employee Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />

        <input
          type="email"
          placeholder="Employee Email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />

        <input
          type="tel"
          placeholder="Phone Number"
          value={phoneNumber}
          onChange={(event) => setPhoneNumber(event.target.value)}
        />

        <select
          value={gender}
          onChange={(event) => setGender(event.target.value)}
        >
          <option value="">Select Gender (Optional)</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="other">Other</option>
          <option value="prefer_not_to_say">Prefer not to say</option>
        </select>

        <h3>Employment Information</h3>

        <input
          type="text"
          placeholder="Job Title / Designation"
          value={role}
          onChange={(event) => setRole(event.target.value)}
          required
        />

        <input
          type="text"
          placeholder="Department"
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
        />

        <label htmlFor="joiningDate">Joining Date</label>
        <input
          id="joiningDate"
          type="date"
          value={joiningDate}
          onChange={(event) => setJoiningDate(event.target.value)}
        />

        <h3>Application Access</h3>

        <select
          value={accessRole}
          onChange={(event) => setAccessRole(event.target.value)}
          required
        >
          <option value="employee">Employee</option>
          <option value="manager">Manager</option>
          <option value="hr">HR</option>
        </select>

        <input
          type="number"
          placeholder="Reporting Manager ID (Optional)"
          value={managerId}
          onChange={(event) => setManagerId(event.target.value)}
          min="1"
        />

        <p>
          After creating the employee, the system automatically generates
          their onboarding checklist.
        </p>

        {error && (
          <p className="employee-list-error" role="alert">
            {error}
          </p>
        )}

        {message && (
          <p className="employee-list-success" role="status">
            {message}
          </p>
        )}

        <button type="submit" disabled={loading}>
          {loading ? "Creating Employee..." : "Create Employee"}
        </button>
      </form>
    </section>
  );
}
