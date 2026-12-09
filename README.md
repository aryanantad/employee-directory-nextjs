# Employee Directory Management System

A full-stack Employee Directory and HR Management System built with **Next.js, TypeScript, Express.js, Prisma, and PostgreSQL**.

The application provides a centralized platform for managing employees, teams, onboarding, document verification, attendance, and leave management. It includes role-based access control for HR, Managers, and Employees, along with an AI-powered assistant.

---

## 1. Project Overview

The Employee Directory Management System simplifies employee management and HR operations through a centralized web application.

The system supports three user roles:

- **HR:** Manages employees, teams, onboarding documents, document verification, and administrative operations.
- **Manager:** Accesses team-related information and management features.
- **Employee:** Accesses personal information, onboarding tasks, document submissions, and attendance-related features.

The application uses a Next.js frontend connected to backend Express microservices, with PostgreSQL as the database.

## 2. Technologies Used

### Frontend

| Technology | Purpose |
|---|---|
| Next.js | React framework and application routing |
| React | Building reusable UI components |
| TypeScript | Type safety and maintainable code |
| Tailwind CSS | Styling and responsive UI |
| CSS | Custom application styling |

### Backend

| Technology | Purpose |
|---|---|
| Node.js | Backend runtime |
| Express.js | REST API development |
| TypeScript | Backend type safety |
| Multer | Handling document and file uploads |
| JWT | Authentication and session security |
| bcrypt | Password hashing where applicable |

### Database and ORM

| Technology | Purpose |
|---|---|
| PostgreSQL | Relational database |
| Neon | Cloud-hosted PostgreSQL |
| Prisma ORM | Database queries and schema management |
| Prisma Migrations | Database schema versioning |

### OCR and Document Processing

| Technology | Purpose |
|---|---|
| Tesseract.js | Extracting text from document images |
| PDF.js | Processing PDF documents |
| Multer Memory Storage | Receiving uploaded documents |
| Node.js File System | Private document storage and file operations |
| Sharp | Image processing for employee profile pictures |

### Development Tools

- Git and GitHub
- npm
- Visual Studio Code
- PowerShell
- Prisma CLI
- TypeScript Compiler

---

## 3. System Architecture

The application follows a microservices-based backend architecture.

```text
                    USER
                      |
                      v
             NEXT.JS FRONTEND
             (React + TypeScript)
                      |
                      v
                NEXT.JS API
                 ROUTES
                      |
             -------------------
             |                 |
             v                 v
       AUTH SERVICE      EMPLOYEE SERVICE
        Express.js         Express.js
             |                 |
             v                 v
       Authentication    Employee Management
       OTP Verification  Onboarding
       JWT Sessions      Document Uploads
       Refresh Tokens    OCR Processing
                         Teams
                         Attendance
                         Leave
             |                 |
             --------+--------
                     |
                     v
               POSTGRESQL
                 (NEON)
                     |
                     v
                PRISMA ORM
```

The Next.js application communicates with the backend services through API routes. The authentication service handles user authentication, while the employee service handles employee-related business operations.

Prisma ORM provides database access and manages schema migrations.

---

## 4. Main Features

### 4.1 Role-Based Authentication

The application supports three roles:

- HR
- Manager
- Employee

Authentication features include:

- OTP-based login.
- JWT-based authentication.
- Access token validation.
- Refresh token rotation.
- Secure authentication cookies.
- Role-based authorization.
- Protected API routes.
- Session validation and activity handling.
- Logout functionality.

Users can access only the features permitted by their assigned roles.

### 4.2 Employee Management

The employee management module provides functionality for:

- Adding employee records.
- Viewing employee information.
- Managing employee details.
- Assigning employee roles.
- Managing employee profile pictures.
- Accessing employee information through the directory.

### 4.3 Team Management

The team management module provides:

- Creating and managing teams.
- Viewing team information.
- Assigning team leaders.
- Adding employees to teams.
- Managing team membership.
- Viewing team members and their details.

### 4.4 Employee Onboarding

The onboarding module digitizes the employee joining process.

Employees can submit onboarding information and upload the required documents.

Supported onboarding categories include:

- Personal information.
- Identity documents.
- Educational certificates.
- Offer letters.

The onboarding workflow includes:

1. An employee logs into the application.
2. The employee accesses the onboarding section.
3. The employee completes the required information.
4. The employee uploads the required documents.
5. The backend validates the uploaded files.
6. The submission is saved in the database.
7. HR reviews the submitted documents.
8. HR approves the documents or requests changes.
9. Employees can make corrections and resubmit documents when changes are requested.

### 4.5 Document Upload and Secure Storage

The onboarding document module includes:

- PDF, JPG, and PNG upload support.
- File size validation.
- File count and upload limits.
- File signature validation.
- Document category validation.
- Version-based document submissions.
- Private document storage.
- Authenticated document downloads.
- HR document review.

Onboarding documents are stored separately from publicly served profile uploads.

This helps prevent private employee documents from being exposed through the application's public uploads directory.

### 4.6 OCR Document Processing

The system includes OCR (Optical Character Recognition) functionality to extract text from uploaded documents.

**OCR technologies:**
- Tesseract.js
- PDF.js

**OCR workflow:**

1. An employee uploads a PDF or image.
2. The backend validates the file type and file signature.
3. The uploaded document is stored securely.
4. The OCR processing module reads the document.
5. PDF.js processes PDF documents.
6. Tesseract.js extracts text from supported document images.
7. Extracted text and OCR processing information are stored in the database.
8. HR can review the submitted documents and their extracted information.

The application also includes an OCR backfill API to process eligible existing documents.

OCR helps reduce manual document reading and supports faster document verification.

### 4.7 HR Document Review

HR users can review onboarding submissions and individual documents.

Available review actions include:

- Approve documents.
- Request changes.
- Add comments explaining requested changes.
- Track review status.
- Record reviewer information.
- Record review timestamps.

Document review statuses include:

- Submitted
- Approved
- Changes Requested

Submission status is updated based on the review results of its documents.

### 4.8 Attendance and Leave Management

The application includes an attendance and leave management section.

It provides a centralized interface for attendance- and leave-related operations.

### 4.9 AI Assistant

The application includes a floating AI assistant integrated into the user interface.

It provides an AI-powered conversational interface to assist users with information and application-related queries.

### 4.10 Dashboard and Navigation

The application provides a role-aware workspace with navigation to the available modules.

The interface includes:

- Dashboard.
- Employee management.
- Team management.
- Onboarding.
- Document management.
- Attendance and leave.
- Profile information.
- Logout.
- Floating AI assistant.

The displayed workspace and available navigation depend on the user's role.

---

## 5. Onboarding and OCR Workflow

The onboarding module is one of the major components of this project.

The overall process is:

```text
EMPLOYEE LOGIN
      |
      v
OPEN ONBOARDING
      |
      v
COMPLETE INFORMATION
      |
      v
UPLOAD DOCUMENTS
      |
      v
BACKEND FILE VALIDATION
      |
      v
PRIVATE DOCUMENT STORAGE
      |
      v
OCR TEXT EXTRACTION
      |
      v
SAVE SUBMISSION AND OCR DATA
      |
      v
HR DOCUMENT REVIEW
      |
      v
  +-----------------------+
  |                       |
  v                       v
APPROVED             CHANGES REQUESTED
  |                       |
  v                       v
ONBOARDING           EMPLOYEE CORRECTS
REVIEW COMPLETE      AND RESUBMITS
```

The system maintains submission versions and document review information to support the correction and resubmission process.

---

## 6. Database Design

The project uses PostgreSQL hosted on Neon, with Prisma ORM for database management.

The database includes models for the application's authentication, employee, team, and onboarding functionality.

Important onboarding-related models include:

### Employee
Stores employee information and profile-related details.

### Onboarding
Tracks the onboarding record and overall onboarding progress for an employee.

### OnboardingTask
Stores onboarding tasks, assignment roles, required status, ordering, and task completion information.

### OnboardingSubmission
Stores employee onboarding submissions, including:

- Employee reference.
- Submission category.
- Submission version.
- Submission status.
- Submitted information.
- Employee comments.
- Submission timestamp.

### OnboardingDocument
Stores document-related metadata, including:

- Stored filename.
- MIME type.
- File size.
- Review status.
- HR comments.
- Reviewer information.
- Review timestamp.
- OCR status.
- Extracted OCR text.
- OCR error information.
- OCR completion timestamp.

Prisma migrations are used to maintain and version database schema changes.

---

## 7. Project Structure

The repository is organized into the Next.js application and backend microservices.

```text
employee-directory-nextjs/
|
|-- app/
|   |-- api/
|   |   |-- onboarding/
|   |   |-- ...
|   |
|   |-- attendance/
|   |-- documents/
|   |-- onboarding/
|   |-- teams/
|   |
|   |-- components/
|   |   |-- OnboardingManager.tsx
|   |   |-- WorkspaceShell.tsx
|   |
|   |-- globals.css
|   |-- page.tsx
|
|-- employee-microservices/
|   |
|   |-- auth-service/
|   |   |-- src/
|   |
|   |-- employee-service/
|       |-- prisma/
|       |-- src/
|       |   |-- server.ts
|       |   |-- onboarding-ocr.ts
|
|-- prisma/
|   |-- migrations/
|   |-- schema.prisma
|
|-- package.json
|-- tsconfig.json
|-- .gitignore
|-- README.md
```

---

## 8. Running the Project Locally

### Prerequisites

Install the following:

- Node.js
- npm
- PostgreSQL database or Neon PostgreSQL account
- Git

### Step 1: Clone the repository

```bash
git clone https://github.com/aryanantad/employee-directory-nextjs.git
```

```bash
cd employee-directory-nextjs
```

### Step 2: Install frontend dependencies

```bash
npm install
```

### Step 3: Configure environment variables

Create the required `.env` files using the environment variable configuration expected by each application.

The project requires configuration for:

- PostgreSQL database connection.
- JWT authentication secrets.
- Authentication service URL.
- Employee service URL.
- OTP-related configuration.
- Other service-specific settings.

Do not commit `.env` files or expose authentication secrets.

The default local service URLs used by the Next.js application are:

```text
Next.js:             http://localhost:3000
Auth Service:        http://localhost:4001
Employee Service:    http://localhost:4002
```

### Step 4: Generate Prisma Client

From the project root:

```bash
npx prisma generate
```

### Step 5: Apply database migrations

```bash
npx prisma migrate deploy
```

Use the correct configured database connection before applying migrations.

### Step 6: Start the backend services

Start the authentication and employee services in their respective directories using their configured npm scripts.

The employee service uses port `4002` by default, and the authentication service uses port `4001` by default.

### Step 7: Start the Next.js application

From the project root:

```bash
npm run dev
```

Open the application:

```text
http://localhost:3000
```

Make sure all required backend services and database connections are running before testing application functionality.

---

## 9. Security Considerations

The application incorporates several security measures:

- JWT-based authentication.
- Role-based authorization.
- Protected API endpoints.
- Secure authentication cookies.
- Refresh token rotation.
- File size and file type validation.
- File signature verification.
- Private onboarding document storage.
- Authenticated document download routes.
- Environment variables for sensitive configuration.
- Password hashing where applicable.

Private employee documents are not intended to be served through the public uploads directory.

---

## 10. Current Implementation Status

The following modules have been implemented and tested during development.

| Module | Status |
|---|---|
| OTP Authentication | Implemented |
| JWT Authentication | Implemented |
| Refresh Token Rotation | Implemented |
| Role-Based Access | Implemented |
| Employee Management | Implemented |
| Profile Pictures | Implemented |
| Team Management | Implemented |
| Employee Onboarding | Implemented |
| Document Upload | Implemented |
| Secure Document Storage | Implemented |
| OCR Text Extraction | Implemented |
| OCR Backfill | Implemented |
| HR Document Review | Implemented |
| Attendance and Leave Interface | Implemented |
| AI Assistant | Integrated |
| Database Migrations | Implemented |

The application has been tested with HR, Manager, and Employee accounts. The onboarding document submission, OCR processing, HR review, approval, and changes-requested workflow have also been tested.

TypeScript validation was successful using:

```bash
npx tsc --noEmit
```

---

## 11. Future Improvements

Potential areas for further development include:

- More advanced attendance reporting.
- Leave request approval workflows.
- Employee analytics and reporting.
- Improved OCR field recognition and automated document validation.
- Email and in-app notifications.
- Audit logs for HR actions.
- Expanded automated testing.
- Deployment and production monitoring.

---

## 12. Author and Repository

**Project:** Employee Directory Management System

**Repository:**  
https://github.com/aryanantad/employee-directory-nextjs

**Primary technologies:** Next.js, React, TypeScript, Express.js, Prisma ORM, PostgreSQL, Tesseract.js, and PDF.js.

---

## License

Add the appropriate license information before distributing this project publicly.
