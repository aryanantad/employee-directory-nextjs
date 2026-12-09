
import "dotenv/config";
import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import cors from "cors";
import jwt, { type JwtPayload } from "jsonwebtoken";
import multer from "multer";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import prisma from "./db.js";
import { extractOnboardingText } from "./onboarding-ocr.js";

const app = express();
const PORT = Number(process.env.PORT) || 4002;

const JWT_ISSUER = "employee-directory-auth";
const ACCESS_TOKEN_COOKIE = "access_token";
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;

const PROFILE_UPLOAD_DIR = path.resolve(
  process.cwd(),
  "uploads",
  "profiles",
);

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
// Private onboarding document storage (never served through /uploads)
const ONBOARDING_STORAGE_DIR = path.resolve(
  process.env.ONBOARDING_STORAGE_DIR ||
    path.join(process.cwd(), "private-onboarding-documents"),
);

const MAX_ONBOARDING_FILE_SIZE = 10 * 1024 * 1024;
const onboardingOcrBackfillInProgress = new Set<string>();

const onboardingUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ONBOARDING_FILE_SIZE,
    files: 5,
    fields: 5,
  },
  fileFilter: (_req, file, callback) => {
    const allowedTypes = [
      "application/pdf",
      "image/jpeg",
      "image/png",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      callback(new Error("Upload PDF, JPG, or PNG files only."));
      return;
    }

    callback(null, true);
  },
});
function getOnboardingFileType(
  buffer: Buffer,
): { mimeType: string; extension: string } | null {
  // PDF signature: %PDF-
  if (
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  ) {
    return {
      mimeType: "application/pdf",
      extension: ".pdf",
    };
  }

  // JPEG signature
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return {
      mimeType: "image/jpeg",
      extension: ".jpg",
    };
  }

  // PNG signature
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return {
      mimeType: "image/png",
      extension: ".png",
    };
  }

  return null;
}
function handleOnboardingUpload(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  onboardingUpload.array("files", 5)(
    req,
    res,
    (error: unknown) => {
      if (!error) {
        next();
        return;
      }

      if (error instanceof multer.MulterError) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? "Each document must be 10 MB or smaller."
            : error.code === "LIMIT_FILE_COUNT"
              ? "You can upload a maximum of 5 documents at once."
              : "Could not receive the uploaded documents.";

        res.status(400).json({ message });
        return;
      }

      res.status(400).json({
        message:
          error instanceof Error
            ? error.message
            : "Could not receive the uploaded documents.",
      });
    },
  );
}
type UserRole = "employee" | "manager" | "hr";

interface AuthenticatedUser {
  email: string;
  role: UserRole;
  sessionId: string;
}

interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  }),
);

app.use(express.json({ limit: "1mb" }));

app.use(
  "/uploads",
  express.static(path.resolve(process.cwd(), "uploads"), {
    dotfiles: "deny",
    index: false,
    maxAge: "1h",
  }),
);

// --------------------------------------------------
// COMMON HELPERS
// --------------------------------------------------

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function getRouteParam(
  value: string | string[] | undefined,
): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function isUserRole(value: unknown): value is UserRole {
  return (
    value === "employee" ||
    value === "manager" ||
    value === "hr"
  );
}

function getCookie(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;

  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");

    if (separator < 0) continue;

    if (part.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(
          part.slice(separator + 1).trim(),
        );
      } catch {
        return null;
      }
    }
  }

  return null;
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getTodayDateOnly(): Date {
  const now = new Date();

  return new Date(
    Date.UTC(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ),
  );
}

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

async function getSignedInEmployee(email: string) {
  return prisma.employee.findFirst({
    where: {
      email: {
        equals: email,
        mode: "insensitive",
      },
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      managerId: true,
    },
  });
}

async function getReporteeIds(managerEmployeeId: number) {
  const reportees = await prisma.employee.findMany({
    where: {
      managerId: managerEmployeeId,
      isActive: true,
    },
    select: {
      id: true,
    },
  });

  return reportees.map((employee) => employee.id);
}

// --------------------------------------------------
// AUTHENTICATION
// --------------------------------------------------

async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const jwtSecret = process.env.JWT_ACCESS_SECRET;

  if (!jwtSecret || jwtSecret.length < 32) {
    console.error("JWT_ACCESS_SECRET is missing or too short.");

    res.status(503).json({
      message: "Authentication service is not configured.",
    });

    return;
  }

  const cookieToken = getCookie(req, ACCESS_TOKEN_COOKIE);
  const authorization = req.headers.authorization;

  const bearerToken = authorization?.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : null;

  const token = cookieToken || bearerToken;

  if (!token) {
    res.status(401).json({
      message: "Please log in first.",
    });

    return;
  }

  try {
    const decoded = jwt.verify(token, jwtSecret, {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
    });

    if (
      typeof decoded === "string" ||
      typeof decoded.sub !== "string" ||
      typeof decoded.email !== "string" ||
      typeof decoded.sid !== "string" ||
      !decoded.sid ||
      normalizeEmail(decoded.sub) !== normalizeEmail(decoded.email)
    ) {
      res.status(401).json({
        message: "Invalid authentication token.",
      });

      return;
    }

    const payload = decoded as JwtPayload & {
      email: string;
      sid: string;
    };

    const email = normalizeEmail(payload.email);
    const now = new Date();
    const idleCutoff = new Date(
      now.getTime() - IDLE_TIMEOUT_MS,
    );

    const session = await prisma.authSession.findUnique({
      where: {
        id: payload.sid,
      },
      select: {
        id: true,
        email: true,
        expiresAt: true,
        lastActivityAt: true,
      },
    });

    if (
      !session ||
      normalizeEmail(session.email) !== email
    ) {
      res.status(401).json({
        message: "Your session is no longer valid. Please sign in again.",
      });

      return;
    }

    if (
      session.expiresAt <= now ||
      session.lastActivityAt <= idleCutoff
    ) {
      await prisma.authSession.deleteMany({
        where: {
          id: session.id,
        },
      });

      res.status(401).json({
        message:
          "Your session expired due to inactivity. Please sign in again.",
      });

      return;
    }

    const assignment = await prisma.userRoleAssignment.findUnique({
      where: {
        email,
      },
      select: {
        role: true,
      },
    });

    if (!assignment || !isUserRole(assignment.role)) {
      await prisma.authSession.deleteMany({
        where: {
          id: session.id,
        },
      });

      res.status(403).json({
        message: "Your account does not have a valid application role.",
      });

      return;
    }

    const employee = await prisma.employee.findFirst({
      where: {
        email: {
          equals: email,
          mode: "insensitive",
        },
      },
      select: {
        isActive: true,
      },
    });

    if (employee && !employee.isActive) {
      await prisma.authSession.deleteMany({
        where: {
          id: session.id,
        },
      });

      res.status(403).json({
        message: "Your account is inactive. Contact HR.",
      });

      return;
    }

    const updated = await prisma.authSession.updateMany({
      where: {
        id: session.id,
        email: session.email,
        expiresAt: {
          gt: now,
        },
        lastActivityAt: {
          gt: idleCutoff,
        },
      },
      data: {
        lastActivityAt: now,
      },
    });

    if (updated.count !== 1) {
      res.status(401).json({
        message: "Your session expired. Please sign in again.",
      });

      return;
    }

    req.user = {
      email,
      role: assignment.role,
      sessionId: session.id,
    };

    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({
        message: "Invalid or expired access token.",
      });

      return;
    }

    console.error("Authentication middleware failed:", error);

    res.status(500).json({
      message: "Could not validate your session.",
    });
  }
}

function requireRole(...allowedRoles: UserRole[]) {
  return (
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.user) {
      res.status(401).json({
        message: "Please log in first.",
      });

      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        message: "You do not have permission to perform this action.",
      });

      return;
    }

    next();
  };
}

const requireHR = requireRole("hr");
const requireManager = requireRole("manager");
const requireEmployeeOrManager = requireRole(
  "employee",
  "manager",
);

// --------------------------------------------------
// EMPLOYEE ACCESS CONTROL
// --------------------------------------------------

async function getEmployeeAccessWhere(user: AuthenticatedUser) {
  if (user.role === "hr") {
    return {};
  }

  const ownEmployee = await prisma.employee.findFirst({
    where: {
      email: {
        equals: user.email,
        mode: "insensitive",
      },
    },
    select: {
      id: true,
    },
  });

  if (!ownEmployee) {
    return {
      id: -1,
    };
  }

  if (user.role === "employee") {
    return {
      id: ownEmployee.id,
    };
  }

  return {
    OR: [
      {
        id: ownEmployee.id,
      },
      {
        managerId: ownEmployee.id,
      },
    ],
  };
}

// --------------------------------------------------
// PROFILE IMAGE UPLOAD
// --------------------------------------------------

const profileUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE,
    files: 1,
    fields: 0,
  },
  fileFilter: (_req, file, callback) => {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      callback(new Error("Upload a JPG, PNG, or WebP image."));
      return;
    }

    callback(null, true);
  },
});

function handleProfileUpload(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  profileUpload.single("file")(
    req,
    res,
    (error: unknown) => {
      if (!error) {
        next();
        return;
      }

      if (error instanceof multer.MulterError) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? "Image must be 5 MB or smaller."
            : error.code === "LIMIT_UNEXPECTED_FILE"
              ? "Please upload one image file using the field named file."
              : "Could not receive the uploaded image.";

        res.status(400).json({
          message,
        });

        return;
      }

      res.status(400).json({
        message:
          error instanceof Error
            ? error.message
            : "Could not receive the uploaded image.",
      });
    },
  );
}

// --------------------------------------------------
// HEALTH
// --------------------------------------------------

app.get("/health", (_req: Request, res: Response) => {
  res.json({
    service: "employee-service",
    status: "running",
  });
});

// --------------------------------------------------
// PROFILE PICTURE
// --------------------------------------------------

app.get(
  "/api/profile-picture",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const profile = await prisma.userProfile.findUnique({
        where: {
          email: req.user!.email,
        },
      });

      res.json({
        profileImagePath: profile?.profileImagePath ?? null,
      });
    } catch (error) {
      console.error("Could not fetch profile picture:", error);

      res.status(500).json({
        message: "Could not fetch profile picture.",
      });
    }
  },
);

app.post(
  "/api/profile-picture",
  requireAuth,
  handleProfileUpload,
  async (req: AuthRequest, res: Response) => {
    if (!req.user || !req.file) {
      res.status(400).json({
        message: "Please select an image.",
      });

      return;
    }

    let savedFilePath: string | null = null;

    try {
      const image = sharp(req.file.buffer, {
        limitInputPixels: 20_000_000,
        failOn: "error",
      });

      const metadata = await image.metadata();

      if (
        !metadata.format ||
        !["jpeg", "png", "webp"].includes(metadata.format)
      ) {
        res.status(400).json({
          message: "Upload a valid JPG, PNG, or WebP image.",
        });

        return;
      }

      await mkdir(PROFILE_UPLOAD_DIR, {
        recursive: true,
      });

      const filename = `${randomUUID()}.webp`;

      savedFilePath = path.join(
        PROFILE_UPLOAD_DIR,
        filename,
      );

      await image
        .rotate()
        .resize(512, 512, {
          fit: "cover",
          position: "centre",
        })
        .webp({
          quality: 85,
        })
        .toFile(savedFilePath);

      const profileImagePath = `/uploads/profiles/${filename}`;

      const existingProfile = await prisma.userProfile.findUnique({
        where: {
          email: req.user.email,
        },
      });

      await prisma.userProfile.upsert({
        where: {
          email: req.user.email,
        },
        create: {
          email: req.user.email,
          profileImagePath,
        },
        update: {
          profileImagePath,
        },
      });

      if (existingProfile?.profileImagePath) {
        const prefix = "/uploads/profiles/";
        const oldPath = existingProfile.profileImagePath;

        if (oldPath.startsWith(prefix)) {
          const oldFilename = oldPath.slice(prefix.length);

          if (
            oldFilename &&
            path.basename(oldFilename) === oldFilename &&
            !oldFilename.includes("..") &&
            oldFilename !== filename
          ) {
            await unlink(
              path.join(PROFILE_UPLOAD_DIR, oldFilename),
            ).catch(() => undefined);
          }
        }
      }

      res.json({
        message: "Profile picture updated successfully.",
        profileImagePath,
      });
    } catch (error) {
      if (savedFilePath) {
        await unlink(savedFilePath).catch(() => undefined);
      }

      console.error("Profile picture upload failed:", error);

      res.status(500).json({
        message: "Could not save the profile picture.",
      });
    }
  },
);

// --------------------------------------------------
// EMPLOYEES
// --------------------------------------------------

app.get(
  "/api/employees",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const where = await getEmployeeAccessWhere(req.user!);

      // Explicit type prevents the connection fingerprint assignment error.
      let connectionFingerprint: {
        host: string;
        port: string;
        database: string;
        schema: string;
        sslmode: string;
        pgbouncer: string;
        connection_limit: string;
        pool_timeout: string;
        parameterNames: string[];
      } = {
        host: "DATABASE_URL not available",
        port: "default",
        database: "unknown",
        schema: "(default)",
        sslmode: "(default)",
        pgbouncer: "(default)",
        connection_limit: "(default)",
        pool_timeout: "(default)",
        parameterNames: [],
      };

      try {
        const connectionString = process.env.DATABASE_URL;

        if (connectionString) {
          const connection = new URL(connectionString);

          connectionFingerprint = {
            host: connection.hostname,
            port: connection.port || "default",
            database: connection.pathname,
            schema: connection.searchParams.get("schema") || "(default)",
            sslmode: connection.searchParams.get("sslmode") || "(default)",
            pgbouncer: connection.searchParams.get("pgbouncer") || "(default)",
            connection_limit:
              connection.searchParams.get("connection_limit") || "(default)",
            pool_timeout:
              connection.searchParams.get("pool_timeout") || "(default)",
            parameterNames: [...connection.searchParams.keys()],
          };
        }
      } catch {
        console.error("Could not parse the server DATABASE_URL.");
      }

      console.log(
        "RUNNING SERVER CONNECTION FINGERPRINT:",
        connectionFingerprint,
      );

      const dbDiagnostic = await prisma.$queryRaw<
        {
          database_name: string;
          schema_name: string;
          database_user: string;
          server_address: string | null;
          server_port: number;
          search_path: string;
          active_schemas: string[];
          has_department: boolean;
        }[]
      >`
        SELECT
          current_database() AS database_name,
          current_schema() AS schema_name,
          current_user AS database_user,
          inet_server_addr()::text AS server_address,
          inet_server_port() AS server_port,
          current_setting('search_path') AS search_path,
          current_schemas(true) AS active_schemas,
          EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = 'employee'
              AND column_name = 'department'
          ) AS has_department
      `;

      console.log(
        "EMPLOYEE SERVICE DATABASE DIAGNOSTICS:",
        dbDiagnostic,
      );

      console.log("EMPLOYEE SERVICE REQUEST:", {
        email: req.user!.email,
        role: req.user!.role,
        accessWhere: where,
        processWorkingDirectory: process.cwd(),
        processId: process.pid,
      });

      const employees = await prisma.employee.findMany({
        where,
        orderBy: {
          id: "asc",
        },
      });

      console.log(
        "Employee records fetched successfully:",
        employees.length,
      );

      res.json(employees);
    } catch (error) {
      console.error("Could not fetch employees:", error);

      res.status(500).json({
        message: "Could not fetch employees.",
      });
    }
  },
);

app.get(
  "/api/employees/:id",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const id = Number(getRouteParam(req.params.id));

    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({
        message: "Invalid employee ID.",
      });

      return;
    }

    try {
      const accessWhere = await getEmployeeAccessWhere(req.user!);

      const employee = await prisma.employee.findFirst({
        where: {
          AND: [
            {
              id,
            },
            accessWhere,
          ],
        },
      });

      if (!employee) {
        res.status(404).json({
          message: "Employee not found.",
        });

        return;
      }

      res.json(employee);
    } catch (error) {
      console.error("Could not fetch employee:", error);

      res.status(500).json({
        message: "Could not fetch employee.",
      });
    }
  },
);

// HR creates employee, role assignment, and onboarding checklist.
app.post(
  "/api/employees",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const {
      name,
      role,
      email,
      accessRole = "employee",
      managerId,
      phoneNumber,
      gender,
      department,
      joiningDate,
    } = req.body ?? {};

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof role !== "string" ||
      !role.trim() ||
      typeof email !== "string" ||
      !validEmail(email.trim())
    ) {
      res.status(400).json({
        message: "Name, job title, and a valid email are required.",
      });
      return;
    }

    if (!isUserRole(accessRole)) {
      res.status(400).json({
        message: "Access role must be employee, manager, or hr.",
      });
      return;
    }

    if (
      managerId !== undefined &&
      managerId !== null &&
      (!Number.isInteger(managerId) || managerId < 1)
    ) {
      res.status(400).json({
        message: "Manager ID must be a positive integer or null.",
      });
      return;
    }

    if (
      department !== undefined &&
      department !== null &&
      typeof department !== "string"
    ) {
      res.status(400).json({
        message: "Department must be a string or null.",
      });
      return;
    }

    if (
      phoneNumber !== undefined &&
      phoneNumber !== null &&
      typeof phoneNumber !== "string"
    ) {
      res.status(400).json({
        message: "Phone number must be a string or null.",
      });
      return;
    }

    if (
      gender !== undefined &&
      gender !== null &&
      typeof gender !== "string"
    ) {
      res.status(400).json({
        message: "Gender must be a string or null.",
      });
      return;
    }

    let parsedJoiningDate: Date | null = null;

    if (
      joiningDate !== undefined &&
      joiningDate !== null &&
      joiningDate !== ""
    ) {
      if (
        typeof joiningDate !== "string" ||
        !isValidCalendarDate(joiningDate)
      ) {
        res.status(400).json({
          message: "Please provide a valid joining date in YYYY-MM-DD format.",
        });
        return;
      }

      parsedJoiningDate = dateOnly(joiningDate);
    }

    const normalizedEmail = normalizeEmail(email);

    try {
      if (managerId != null) {
        const manager = await prisma.employee.findUnique({
          where: {
            id: managerId,
          },
          select: {
            id: true,
            email: true,
            isActive: true,
          },
        });

        if (!manager || !manager.isActive || !manager.email) {
          res.status(400).json({
            message: "The selected manager does not exist or is inactive.",
          });
          return;
        }

        const managerAssignment =
          await prisma.userRoleAssignment.findUnique({
            where: {
              email: normalizeEmail(manager.email),
            },
            select: {
              role: true,
            },
          });

        if (managerAssignment?.role !== "manager") {
          res.status(400).json({
            message:
              "The selected employee does not have the manager access role.",
          });
          return;
        }
      }

      const defaultTasks = [
        {
          title: "Submit personal information",
          description: "Review and provide your personal information.",
          assignedToRole: "employee",
          sortOrder: 1,
        },
        {
          title: "Upload identity documents",
          description: "Submit the required identity documents.",
          assignedToRole: "employee",
          sortOrder: 2,
        },
        {
          title: "Submit educational certificates",
          description: "Provide your educational qualification certificates.",
          assignedToRole: "employee",
          sortOrder: 3,
        },
        {
          title: "Review offer letter",
          description: "Review the offer letter and confirm its details.",
          assignedToRole: "employee",
          sortOrder: 4,
        },
        {
          title: "Verify employee documents",
          description: "HR must review and verify submitted documents.",
          assignedToRole: "hr",
          sortOrder: 5,
        },
        {
          title: "Assign reporting manager",
          description: "Confirm the employee's reporting manager.",
          assignedToRole: "hr",
          sortOrder: 6,
        },
        {
          title: "Acknowledge company policies",
          description: "Read and acknowledge the applicable company policies.",
          assignedToRole: "employee",
          sortOrder: 7,
        },
        {
          title: "Complete onboarding",
          description:
            "HR confirms that all required onboarding steps are complete.",
          assignedToRole: "hr",
          sortOrder: 8,
        },
      ];

      const result = await prisma.$transaction(async (tx) => {
        const employee = await tx.employee.create({
          data: {
            name: name.trim(),
            role: role.trim(),
            email: normalizedEmail,
            managerId: managerId ?? null,
            phoneNumber:
              typeof phoneNumber === "string"
                ? phoneNumber.trim() || null
                : null,
            gender:
              typeof gender === "string"
                ? gender.trim() || null
                : null,
            department:
              typeof department === "string"
                ? department.trim() || null
                : null,
            joiningDate: parsedJoiningDate,
          },
        });

        await tx.userRoleAssignment.upsert({
          where: {
            email: normalizedEmail,
          },
          create: {
            email: normalizedEmail,
            role: accessRole,
          },
          update: {
            role: accessRole,
          },
        });

        const onboarding = await tx.onboarding.create({
          data: {
            employeeId: employee.id,
            status: "pending",
            tasks: {
              create: defaultTasks,
            },
          },
          include: {
            tasks: {
              orderBy: {
                sortOrder: "asc",
              },
            },
          },
        });

        return {
          employee,
          onboarding,
        };
      });

      res.status(201).json({
        message:
          "Employee created, access role assigned, and onboarding checklist generated successfully.",
        employee: result.employee,
        onboarding: result.onboarding,
        accessRole,
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message:
            "An employee or role assignment already exists for this email.",
        });
        return;
      }

      console.error("Could not create employee:", error);

      res.status(500).json({
        message: "Could not create employee.",
      });
    }
  },
);

// HR updates employee profile fields.
app.put(
  "/api/employees/:id",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const id = Number(getRouteParam(req.params.id));
    const body = req.body ?? {};

    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({
        message: "A valid employee ID is required.",
      });

      return;
    }

    if (typeof body.isActive === "boolean") {
      try {
        const employee = await prisma.employee.update({
          where: {
            id,
          },
          data: {
            isActive: body.isActive,
          },
        });

        if (!body.isActive && employee.email) {
          const email = normalizeEmail(employee.email);

          await prisma.authSession.deleteMany({
            where: {
              email: {
                equals: email,
                mode: "insensitive",
              },
            },
          });

          await prisma.refreshToken.updateMany({
            where: {
              email: {
                equals: email,
                mode: "insensitive",
              },
              revokedAt: null,
            },
            data: {
              revokedAt: new Date(),
            },
          });
        }

        res.json({
          message: body.isActive
            ? "Employee activated successfully."
            : "Employee deactivated successfully.",
          employee,
        });
      } catch (error) {
        if (isPrismaError(error, "P2025")) {
          res.status(404).json({
            message: "Employee not found.",
          });
          return;
        }

        console.error("Could not update employee status:", error);

        res.status(500).json({
          message: "Could not update employee status.",
        });
      }

      return;
    }

    const {
      name,
      role,
      email,
      phoneNumber,
      gender,
      managerId,
    } = body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof role !== "string" ||
      !role.trim()
    ) {
      res.status(400).json({
        message: "A valid name and job title are required.",
      });

      return;
    }

    if (
      email !== undefined &&
      (typeof email !== "string" || !validEmail(email.trim()))
    ) {
      res.status(400).json({
        message: "Please provide a valid email address.",
      });

      return;
    }

    if (
      managerId !== undefined &&
      managerId !== null &&
      (!Number.isInteger(managerId) ||
        managerId < 1 ||
        managerId === id)
    ) {
      res.status(400).json({
        message: "A valid manager ID is required.",
      });

      return;
    }

    try {
      const existing = await prisma.employee.findUnique({
        where: {
          id,
        },
      });

      if (!existing) {
        res.status(404).json({
          message: "Employee not found.",
        });

        return;
      }

      const oldEmail = existing.email
        ? normalizeEmail(existing.email)
        : null;

      const newEmail =
        email !== undefined
          ? normalizeEmail(email)
          : oldEmail;

      if (managerId != null) {
        const manager = await prisma.employee.findUnique({
          where: {
            id: managerId,
          },
          select: {
            id: true,
            email: true,
            isActive: true,
          },
        });

        if (!manager || !manager.isActive || !manager.email) {
          res.status(400).json({
            message: "The selected manager does not exist or is inactive.",
          });

          return;
        }

        const managerRole = await prisma.userRoleAssignment.findUnique({
          where: {
            email: normalizeEmail(manager.email),
          },
          select: {
            role: true,
          },
        });

        if (managerRole?.role !== "manager") {
          res.status(400).json({
            message: "The selected employee is not assigned the manager role.",
          });

          return;
        }
      }

      const employee = await prisma.$transaction(async (tx) => {
        const updatedEmployee = await tx.employee.update({
          where: {
            id,
          },
          data: {
            name: name.trim(),
            role: role.trim(),
            ...(email !== undefined ? { email: newEmail } : {}),
            ...(phoneNumber !== undefined
              ? {
                  phoneNumber:
                    typeof phoneNumber === "string"
                      ? phoneNumber.trim() || null
                      : null,
                }
              : {}),
            ...(gender !== undefined
              ? {
                  gender:
                    typeof gender === "string"
                      ? gender.trim() || null
                      : null,
                }
              : {}),
            ...(managerId !== undefined ? { managerId } : {}),
          },
        });

        if (oldEmail && newEmail && oldEmail !== newEmail) {
          const assignment = await tx.userRoleAssignment.findUnique({
            where: {
              email: oldEmail,
            },
          });

          if (assignment) {
            await tx.userRoleAssignment.delete({
              where: {
                email: oldEmail,
              },
            });

            await tx.userRoleAssignment.upsert({
              where: {
                email: newEmail,
              },
              create: {
                email: newEmail,
                role: assignment.role,
              },
              update: {
                role: assignment.role,
              },
            });
          }

          await tx.userProfile.updateMany({
            where: {
              email: oldEmail,
            },
            data: {
              email: newEmail,
            },
          });

          await tx.authSession.deleteMany({
            where: {
              email: oldEmail,
            },
          });

          await tx.refreshToken.updateMany({
            where: {
              email: oldEmail,
              revokedAt: null,
            },
            data: {
              revokedAt: new Date(),
            },
          });

          await tx.otpChallenge.deleteMany({
            where: {
              email: oldEmail,
            },
          });
        }

        return updatedEmployee;
      });

      res.json({
        message: "Employee details updated successfully.",
        employee,
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "The email address is already assigned to another account.",
        });

        return;
      }

      if (isPrismaError(error, "P2025")) {
        res.status(404).json({
          message: "Employee not found.",
        });

        return;
      }

      console.error("Could not update employee:", error);

      res.status(500).json({
        message: "Could not update employee.",
      });
    }
  },
);

app.delete(
  "/api/employees/:id",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const id = Number(getRouteParam(req.params.id));

    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({
        message: "Invalid employee ID.",
      });

      return;
    }

    try {
      const employee = await prisma.employee.update({
        where: {
          id,
        },
        data: {
          isActive: false,
        },
        select: {
          id: true,
          email: true,
          isActive: true,
        },
      });

      if (employee.email) {
        const email = normalizeEmail(employee.email);

        await prisma.authSession.deleteMany({
          where: {
            email,
          },
        });

        await prisma.refreshToken.updateMany({
          where: {
            email,
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
          },
        });
      }

      res.json({
        message: "Employee deactivated successfully.",
        employee,
      });
    } catch (error) {
      if (isPrismaError(error, "P2025")) {
        res.status(404).json({
          message: "Employee not found.",
        });

        return;
      }

      console.error("Could not deactivate employee:", error);

      res.status(500).json({
        message: "Could not deactivate employee.",
      });
    }
  },
);

app.patch(
  "/api/employees/:id/access-role",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const id = Number(getRouteParam(req.params.id));
    const { accessRole } = req.body ?? {};

    if (!Number.isInteger(id) || id < 1 || !isUserRole(accessRole)) {
      res.status(400).json({
        message: "Provide a valid employee ID and access role.",
      });

      return;
    }

    try {
      const employee = await prisma.employee.findUnique({
        where: {
          id,
        },
        select: {
          id: true,
          email: true,
        },
      });

      if (!employee?.email) {
        res.status(404).json({
          message: "Employee or employee email not found.",
        });

        return;
      }

      const email = normalizeEmail(employee.email);

      await prisma.userRoleAssignment.upsert({
        where: {
          email,
        },
        create: {
          email,
          role: accessRole,
        },
        update: {
          role: accessRole,
        },
      });

      await prisma.authSession.deleteMany({
        where: {
          email,
        },
      });

      await prisma.refreshToken.updateMany({
        where: {
          email,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });

      res.json({
        message: "Access role updated. The user must sign in again.",
        email,
        accessRole,
      });
    } catch (error) {
      console.error("Could not update access role:", error);

      res.status(500).json({
        message: "Could not update access role.",
      });
    }
  },
);

app.patch(
  "/api/employees/:id/manager",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const id = Number(getRouteParam(req.params.id));
    const { managerId } = req.body ?? {};

    if (
      !Number.isInteger(id) ||
      id < 1 ||
      (managerId !== null &&
        (!Number.isInteger(managerId) || managerId < 1))
    ) {
      res.status(400).json({
        message: "Provide a valid employee ID and manager ID (or null).",
      });

      return;
    }

    if (managerId === id) {
      res.status(400).json({
        message: "An employee cannot be their own manager.",
      });

      return;
    }

    try {
      if (managerId !== null) {
        const manager = await prisma.employee.findUnique({
          where: {
            id: managerId,
          },
          select: {
            email: true,
            isActive: true,
          },
        });

        if (!manager?.email || !manager.isActive) {
          res.status(400).json({
            message: "The selected manager does not exist or is inactive.",
          });

          return;
        }

        const assignment = await prisma.userRoleAssignment.findUnique({
          where: {
            email: normalizeEmail(manager.email),
          },
          select: {
            role: true,
          },
        });

        if (assignment?.role !== "manager") {
          res.status(400).json({
            message: "The selected employee does not have the manager role.",
          });

          return;
        }
      }

      const employee = await prisma.employee.update({
        where: {
          id,
        },
        data: {
          managerId,
        },
      });

      res.json({
        message: "Reporting manager updated successfully.",
        employee,
      });
    } catch (error) {
      if (isPrismaError(error, "P2025")) {
        res.status(404).json({
          message: "Employee not found.",
        });

        return;
      }

      console.error("Could not assign manager:", error);

      res.status(500).json({
        message: "Could not assign manager.",
      });
    }
  },
);

// --------------------------------------------------
// TEAM MANAGEMENT
// --------------------------------------------------

const teamInclude = {
  leader: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  },
  members: {
    orderBy: {
      createdAt: "asc" as const,
    },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  },
  _count: {
    select: {
      members: true,
    },
  },
};

app.get(
  "/api/teams",
  requireAuth,
  requireRole("manager", "hr"),
  async (_req: Request, res: Response) => {
    try {
      const teams = await prisma.team.findMany({
        orderBy: {
          name: "asc",
        },
        include: teamInclude,
      });

      res.json(teams);
    } catch (error) {
      console.error("Could not fetch teams:", error);

      res.status(500).json({
        message: "Could not fetch teams.",
      });
    }
  },
);

app.get(
  "/api/teams/:id",
  requireAuth,
  requireRole("manager", "hr"),
  async (req: Request, res: Response) => {
    const id = Number(getRouteParam(req.params.id));

    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({
        message: "Invalid team ID.",
      });

      return;
    }

    try {
      const team = await prisma.team.findUnique({
        where: {
          id,
        },
        include: teamInclude,
      });

      if (!team) {
        res.status(404).json({
          message: "Team not found.",
        });

        return;
      }

      res.json(team);
    } catch (error) {
      console.error("Could not fetch team:", error);

      res.status(500).json({
        message: "Could not fetch team.",
      });
    }
  },
);

app.post(
  "/api/teams",
  requireAuth,
  requireRole("manager", "hr"),
  async (req: Request, res: Response) => {
    const { name, description, leaderEmployeeId } = req.body ?? {};

    if (typeof name !== "string" || !name.trim()) {
      res.status(400).json({
        message: "Team name is required.",
      });

      return;
    }

    if (
      leaderEmployeeId !== undefined &&
      leaderEmployeeId !== null &&
      (!Number.isInteger(leaderEmployeeId) || leaderEmployeeId < 1)
    ) {
      res.status(400).json({
        message: "Leader employee ID must be a positive integer or null.",
      });

      return;
    }

    try {
      if (leaderEmployeeId != null) {
        const leader = await prisma.employee.findUnique({
          where: {
            id: leaderEmployeeId,
          },
          select: {
            id: true,
            isActive: true,
          },
        });

        if (!leader || !leader.isActive) {
          res.status(400).json({
            message: "The selected team leader does not exist or is inactive.",
          });

          return;
        }
      }

      const team = await prisma.team.create({
        data: {
          name: name.trim(),
          description:
            typeof description === "string"
              ? description.trim() || null
              : null,
          leaderEmployeeId: leaderEmployeeId ?? null,
        },
        include: teamInclude,
      });

      res.status(201).json({
        message: "Team created successfully.",
        team,
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "A team with this name already exists.",
        });

        return;
      }

      console.error("Could not create team:", error);

      res.status(500).json({
        message: "Could not create team.",
      });
    }
  },
);

app.put(
  "/api/teams/:id",
  requireAuth,
  requireRole("manager", "hr"),
  async (req: Request, res: Response) => {
    const id = Number(getRouteParam(req.params.id));
    const { name, description, leaderEmployeeId } = req.body ?? {};

    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({
        message: "Invalid team ID.",
      });

      return;
    }

    if (
      name === undefined &&
      description === undefined &&
      leaderEmployeeId === undefined
    ) {
      res.status(400).json({
        message: "Provide at least one team field to update.",
      });

      return;
    }

    if (
      name !== undefined &&
      (typeof name !== "string" || !name.trim())
    ) {
      res.status(400).json({
        message: "Team name must be a non-empty string.",
      });

      return;
    }

    if (
      leaderEmployeeId !== undefined &&
      leaderEmployeeId !== null &&
      (!Number.isInteger(leaderEmployeeId) || leaderEmployeeId < 1)
    ) {
      res.status(400).json({
        message: "Leader employee ID must be a positive integer or null.",
      });

      return;
    }

    try {
      if (leaderEmployeeId != null) {
        const leader = await prisma.employee.findUnique({
          where: {
            id: leaderEmployeeId,
          },
          select: {
            id: true,
            isActive: true,
          },
        });

        if (!leader || !leader.isActive) {
          res.status(400).json({
            message: "The selected team leader does not exist or is inactive.",
          });

          return;
        }
      }

      const team = await prisma.team.update({
        where: {
          id,
        },
        data: {
          ...(name !== undefined ? { name: name.trim() } : {}),
          ...(description !== undefined
            ? {
                description:
                  typeof description === "string"
                    ? description.trim() || null
                    : null,
              }
            : {}),
          ...(leaderEmployeeId !== undefined
            ? { leaderEmployeeId }
            : {}),
        },
        include: teamInclude,
      });

      res.json({
        message: "Team updated successfully.",
        team,
      });
    } catch (error) {
      if (isPrismaError(error, "P2025")) {
        res.status(404).json({
          message: "Team not found.",
        });

        return;
      }

      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "A team with this name already exists.",
        });

        return;
      }

      console.error("Could not update team:", error);

      res.status(500).json({
        message: "Could not update team.",
      });
    }
  },
);

app.post(
  "/api/teams/:id/members",
  requireAuth,
  requireRole("manager", "hr"),
  async (req: Request, res: Response) => {
    const teamId = Number(getRouteParam(req.params.id));
    const { employeeId } = req.body ?? {};

    if (
      !Number.isInteger(teamId) ||
      teamId < 1 ||
      !Number.isInteger(employeeId) ||
      employeeId < 1
    ) {
      res.status(400).json({
        message: "Valid team and employee IDs are required.",
      });

      return;
    }

    try {
      const membership = await prisma.teamMembership.create({
        data: {
          teamId,
          employeeId,
        },
        include: {
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          team: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });

      res.status(201).json({
        message: "Team member added successfully.",
        membership,
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "This employee is already a member of the team.",
        });

        return;
      }

      if (isPrismaError(error, "P2003")) {
        res.status(400).json({
          message: "The team or employee does not exist.",
        });

        return;
      }

      console.error("Could not add team member:", error);

      res.status(500).json({
        message: "Could not add team member.",
      });
    }
  },
);

app.delete(
  "/api/teams/:id/members/:employeeId",
  requireAuth,
  requireRole("manager", "hr"),
  async (req: Request, res: Response) => {
    const teamId = Number(getRouteParam(req.params.id));
    const employeeId = Number(getRouteParam(req.params.employeeId));

    if (
      !Number.isInteger(teamId) ||
      teamId < 1 ||
      !Number.isInteger(employeeId) ||
      employeeId < 1
    ) {
      res.status(400).json({
        message: "Invalid team ID or employee ID.",
      });

      return;
    }

    try {
      const result = await prisma.teamMembership.deleteMany({
        where: {
          teamId,
          employeeId,
        },
      });

      if (result.count === 0) {
        res.status(404).json({
          message: "This employee is not a member of the team.",
        });

        return;
      }

      res.json({
        message: "Team member removed successfully.",
      });
    } catch (error) {
      console.error("Could not remove team member:", error);

      res.status(500).json({
        message: "Could not remove team member.",
      });
    }
  },
);

app.delete(
  "/api/teams/:id",
  requireAuth,
  requireHR,
  async (req: Request, res: Response) => {
    const id = Number(getRouteParam(req.params.id));

    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({
        message: "Invalid team ID.",
      });

      return;
    }

    try {
      await prisma.team.delete({
        where: {
          id,
        },
      });

      res.json({
        message: "Team deleted successfully.",
      });
    } catch (error) {
      if (isPrismaError(error, "P2025")) {
        res.status(404).json({
          message: "Team not found.",
        });

        return;
      }

      console.error("Could not delete team:", error);

      res.status(500).json({
        message: "Could not delete team.",
      });
    }
  },
);

// --------------------------------------------------
// LEAVE TYPES
// --------------------------------------------------

const DEFAULT_LEAVE_TYPES = [
  {
    name: "Casual Leave",
    description: "Leave for personal matters",
    isPaid: true,
  },
  {
    name: "Sick Leave",
    description: "Leave for illness or medical needs",
    isPaid: true,
  },
  {
    name: "Earned Leave",
    description: "Planned earned leave",
    isPaid: true,
  },
];

app.get(
  "/api/leave-types",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      for (const type of DEFAULT_LEAVE_TYPES) {
        await prisma.leaveType.upsert({
          where: {
            name: type.name,
          },
          create: type,
          update: {},
        });
      }

      const leaveTypes = await prisma.leaveType.findMany({
        where:
          req.user!.role === "hr"
            ? {}
            : {
                isActive: true,
              },
        orderBy: {
          name: "asc",
        },
      });

      res.json(leaveTypes);
    } catch (error) {
      console.error("Could not fetch leave types:", error);

      res.status(500).json({
        message: "Could not fetch leave types.",
      });
    }
  },
);

app.post(
  "/api/leave-types",
  requireAuth,
  requireHR,
  async (req: Request, res: Response) => {
    const {
      name,
      description,
      isPaid = true,
    } = req.body ?? {};

    if (typeof name !== "string" || !name.trim()) {
      res.status(400).json({
        message: "Leave type name is required.",
      });

      return;
    }

    if (typeof isPaid !== "boolean") {
      res.status(400).json({
        message: "isPaid must be true or false.",
      });

      return;
    }

    try {
      const leaveType = await prisma.leaveType.create({
        data: {
          name: name.trim(),
          description:
            typeof description === "string"
              ? description.trim() || null
              : null,
          isPaid,
        },
      });

      res.status(201).json({
        message: "Leave type created successfully.",
        leaveType,
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "A leave type with this name already exists.",
        });

        return;
      }

      console.error("Could not create leave type:", error);

      res.status(500).json({
        message: "Could not create leave type.",
      });
    }
  },
);

app.patch(
  "/api/leave-types/:id",
  requireAuth,
  requireHR,
  async (req: Request, res: Response) => {
    const id = getRouteParam(req.params.id);

    const {
      name,
      description,
      isPaid,
      isActive,
    } = req.body ?? {};

    if (!id) {
      res.status(400).json({
        message: "A valid leave type ID is required.",
      });

      return;
    }

    if (
      name === undefined &&
      description === undefined &&
      isPaid === undefined &&
      isActive === undefined
    ) {
      res.status(400).json({
        message: "Provide at least one field to update.",
      });

      return;
    }

    if (
      name !== undefined &&
      (typeof name !== "string" || !name.trim())
    ) {
      res.status(400).json({
        message: "Leave type name must be a non-empty string.",
      });

      return;
    }

    if (isPaid !== undefined && typeof isPaid !== "boolean") {
      res.status(400).json({
        message: "isPaid must be true or false.",
      });

      return;
    }

    if (isActive !== undefined && typeof isActive !== "boolean") {
      res.status(400).json({
        message: "isActive must be true or false.",
      });

      return;
    }

    try {
      const leaveType = await prisma.leaveType.update({
        where: {
          id,
        },
        data: {
          ...(name !== undefined ? { name: name.trim() } : {}),
          ...(description !== undefined
            ? {
                description:
                  typeof description === "string"
                    ? description.trim() || null
                    : null,
              }
            : {}),
          ...(isPaid !== undefined ? { isPaid } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
        },
      });

      res.json({
        message: "Leave type updated successfully.",
        leaveType,
      });
    } catch (error) {
      if (isPrismaError(error, "P2025")) {
        res.status(404).json({
          message: "Leave type not found.",
        });

        return;
      }

      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "A leave type with this name already exists.",
        });

        return;
      }

      console.error("Could not update leave type:", error);

      res.status(500).json({
        message: "Could not update leave type.",
      });
    }
  },
);

// --------------------------------------------------
// ATTENDANCE
// --------------------------------------------------

app.post(
  "/api/attendance/check-in",
  requireAuth,
  requireEmployeeOrManager,
  async (req: AuthRequest, res: Response) => {
    try {
      const employee = await getSignedInEmployee(req.user!.email);

      if (!employee) {
        res.status(404).json({
          message: "No active employee account matches your login.",
        });

        return;
      }

      const attendanceDate = getTodayDateOnly();

      const existing = await prisma.attendanceRecord.findUnique({
        where: {
          employeeId_attendanceDate: {
            employeeId: employee.id,
            attendanceDate,
          },
        },
      });

      if (existing) {
        res.status(409).json({
          message: existing.checkOut
            ? "You have already completed attendance for today."
            : "You have already checked in today.",
          attendance: existing,
        });

        return;
      }

      const attendance = await prisma.attendanceRecord.create({
        data: {
          employeeId: employee.id,
          attendanceDate,
          checkIn: new Date(),
          status: "present",
        },
      });

      res.status(201).json({
        message: "Check-in recorded successfully.",
        attendance,
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        res.status(409).json({
          message: "Attendance has already been recorded for today.",
        });

        return;
      }

      console.error("Check-in failed:", error);

      res.status(500).json({
        message: "Could not record check-in.",
      });
    }
  },
);

app.post(
  "/api/attendance/check-out",
  requireAuth,
  requireEmployeeOrManager,
  async (req: AuthRequest, res: Response) => {
    try {
      const employee = await getSignedInEmployee(req.user!.email);

      if (!employee) {
        res.status(404).json({
          message: "No active employee account matches your login.",
        });

        return;
      }

      const attendanceDate = getTodayDateOnly();

      const existing = await prisma.attendanceRecord.findUnique({
        where: {
          employeeId_attendanceDate: {
            employeeId: employee.id,
            attendanceDate,
          },
        },
      });

      if (!existing) {
        res.status(400).json({
          message: "Check in before checking out.",
        });

        return;
      }

      if (existing.checkOut) {
        res.status(409).json({
          message: "You have already checked out today.",
          attendance: existing,
        });

        return;
      }

      const checkOut = new Date();

      if (checkOut <= existing.checkIn) {
        res.status(400).json({
          message: "Check-out time must be after check-in time.",
        });

        return;
      }

      const result = await prisma.attendanceRecord.updateMany({
        where: {
          id: existing.id,
          checkOut: null,
        },
        data: {
          checkOut,
        },
      });

      if (result.count !== 1) {
        res.status(409).json({
          message: "Attendance was already updated.",
        });

        return;
      }

      const attendance = await prisma.attendanceRecord.findUnique({
        where: {
          id: existing.id,
        },
      });

      res.json({
        message: "Check-out recorded successfully.",
        attendance,
        durationMinutes: Math.floor(
          (checkOut.getTime() - existing.checkIn.getTime()) / 60000,
        ),
      });
    } catch (error) {
      console.error("Check-out failed:", error);

      res.status(500).json({
        message: "Could not record check-out.",
      });
    }
  },
);

app.get(
  "/api/attendance",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const allRecords =
        req.query.all === "true" && req.user!.role === "hr";

      if (
        req.query.all === "true" &&
        req.user!.role !== "hr"
      ) {
        res.status(403).json({
          message: "Only HR can view organization-wide attendance.",
        });

        return;
      }

      const employee = allRecords
        ? null
        : await getSignedInEmployee(req.user!.email);

      if (!allRecords && !employee) {
        res.status(404).json({
          message: "No active employee account matches your login.",
        });

        return;
      }

      const records = await prisma.attendanceRecord.findMany({
        where: allRecords
          ? {}
          : {
              employeeId: employee!.id,
            },
        include: allRecords
          ? {
              employee: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            }
          : undefined,
        orderBy: [
          {
            attendanceDate: "desc",
          },
          {
            checkIn: "desc",
          },
        ],
        take: 365,
      });

      res.json(records);
    } catch (error) {
      console.error("Could not fetch attendance:", error);

      res.status(500).json({
        message: "Could not fetch attendance records.",
      });
    }
  },
);

app.get(
  "/api/attendance/team",
  requireAuth,
  requireRole("manager", "hr"),
  async (req: AuthRequest, res: Response) => {
    try {
      let employeeIds: number[] | undefined;

      if (req.user!.role === "manager") {
        const manager = await getSignedInEmployee(req.user!.email);

        if (!manager) {
          res.status(404).json({
            message: "Manager employee record not found.",
          });

          return;
        }

        employeeIds = await getReporteeIds(manager.id);
      }

      const records = await prisma.attendanceRecord.findMany({
        where: employeeIds
          ? {
              employeeId: {
                in: employeeIds,
              },
            }
          : {},
        include: {
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: [
          {
            attendanceDate: "desc",
          },
          {
            checkIn: "desc",
          },
        ],
        take: 1000,
      });

      res.json(records);
    } catch (error) {
      console.error("Could not fetch team attendance:", error);

      res.status(500).json({
        message: "Could not fetch team attendance.",
      });
    }
  },
);

app.get(
  "/api/attendance/organization",
  requireAuth,
  requireHR,
  async (_req: Request, res: Response) => {
    try {
      const records = await prisma.attendanceRecord.findMany({
        include: {
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: [
          {
            attendanceDate: "desc",
          },
          {
            checkIn: "desc",
          },
        ],
        take: 2000,
      });

      res.json(records);
    } catch (error) {
      console.error("Could not fetch organization attendance:", error);

      res.status(500).json({
        message: "Could not fetch organization attendance.",
      });
    }
  },
);

app.get(
  "/api/attendance/today",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const employee = await getSignedInEmployee(req.user!.email);

      if (!employee) {
        res.status(404).json({
          message: "No active employee account matches your login.",
        });

        return;
      }

      const attendance = await prisma.attendanceRecord.findUnique({
        where: {
          employeeId_attendanceDate: {
            employeeId: employee.id,
            attendanceDate: getTodayDateOnly(),
          },
        },
      });

      res.json({
        attendance,
      });
    } catch (error) {
      console.error("Could not fetch today's attendance:", error);

      res.status(500).json({
        message: "Could not fetch today's attendance.",
      });
    }
  },
);

// --------------------------------------------------
// LEAVE APPLICATION
// --------------------------------------------------

app.post(
  "/api/leaves",
  requireAuth,
  requireEmployeeOrManager,
  async (req: AuthRequest, res: Response) => {
    const {
      leaveTypeId,
      startDate,
      endDate,
      reason,
    } = req.body ?? {};

    if (
      typeof leaveTypeId !== "string" ||
      !leaveTypeId.trim() ||
      typeof startDate !== "string" ||
      typeof endDate !== "string" ||
      typeof reason !== "string" ||
      !reason.trim()
    ) {
      res.status(400).json({
        message: "Leave type, start date, end date, and reason are required.",
      });

      return;
    }

    if (
      !isValidCalendarDate(startDate) ||
      !isValidCalendarDate(endDate)
    ) {
      res.status(400).json({
        message: "Provide valid dates in YYYY-MM-DD format.",
      });

      return;
    }

    if (endDate < startDate) {
      res.status(400).json({
        message: "End date cannot be before start date.",
      });

      return;
    }

    const today = getTodayDateOnly()
      .toISOString()
      .slice(0, 10);

    if (startDate < today) {
      res.status(400).json({
        message: "Leave cannot start in the past.",
      });

      return;
    }

    if (reason.trim().length > 1000) {
      res.status(400).json({
        message: "Leave reason must be 1000 characters or fewer.",
      });

      return;
    }

    try {
      const employee = await getSignedInEmployee(req.user!.email);

      if (!employee) {
        res.status(404).json({
          message: "No active employee account matches your login.",
        });

        return;
      }

      const leaveType = await prisma.leaveType.findFirst({
        where: {
          id: leaveTypeId.trim(),
          isActive: true,
        },
        select: {
          id: true,
        },
      });

      if (!leaveType) {
        res.status(400).json({
          message: "The selected leave type does not exist or is inactive.",
        });

        return;
      }

      const overlapping = await prisma.leaveRequest.findFirst({
        where: {
          employeeId: employee.id,
          status: {
            in: ["pending", "approved"],
          },
          startDate: {
            lte: dateOnly(endDate),
          },
          endDate: {
            gte: dateOnly(startDate),
          },
        },
        select: {
          id: true,
        },
      });

      if (overlapping) {
        res.status(409).json({
          message:
            "You already have a pending or approved leave for these dates.",
        });

        return;
      }

      const leave = await prisma.leaveRequest.create({
        data: {
          employeeId: employee.id,
          leaveTypeId: leaveTypeId.trim(),
          startDate: dateOnly(startDate),
          endDate: dateOnly(endDate),
          reason: reason.trim(),
          status: "pending",
        },
        include: {
          leaveType: {
            select: {
              id: true,
              name: true,
              isPaid: true,
            },
          },
        },
      });

      res.status(201).json({
        message: "Leave request submitted successfully.",
        leave,
      });
    } catch (error) {
      console.error("Could not submit leave request:", error);

      res.status(500).json({
        message: "Could not submit leave request.",
      });
    }
  },
);

app.get(
  "/api/leaves",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const allRequests =
        req.query.all === "true" && req.user!.role === "hr";

      if (
        req.query.all === "true" &&
        req.user!.role !== "hr"
      ) {
        res.status(403).json({
          message: "Only HR can view all organization leave requests.",
        });

        return;
      }

      const employee = allRequests
        ? null
        : await getSignedInEmployee(req.user!.email);

      if (!allRequests && !employee) {
        res.status(404).json({
          message: "No active employee account matches your login.",
        });

        return;
      }

      const leaves = await prisma.leaveRequest.findMany({
        where: allRequests
          ? {}
          : {
              employeeId: employee!.id,
            },
        include: {
          leaveType: {
            select: {
              id: true,
              name: true,
              isPaid: true,
            },
          },
          ...(allRequests
            ? {
                employee: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              }
            : {}),
          reviewer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 500,
      });

      res.json(leaves);
    } catch (error) {
      console.error("Could not fetch leave requests:", error);

      res.status(500).json({
        message: "Could not fetch leave requests.",
      });
    }
  },
);

app.get(
  "/api/leaves/team",
  requireAuth,
  requireManager,
  async (req: AuthRequest, res: Response) => {
    try {
      const manager = await getSignedInEmployee(req.user!.email);

      if (!manager) {
        res.status(404).json({
          message: "Manager employee record not found.",
        });

        return;
      }

      const reporteeIds = await getReporteeIds(manager.id);

      const leaves = await prisma.leaveRequest.findMany({
        where: {
          employeeId: {
            in: reporteeIds,
          },
        },
        include: {
          leaveType: {
            select: {
              id: true,
              name: true,
              isPaid: true,
            },
          },
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          reviewer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 500,
      });

      res.json(leaves);
    } catch (error) {
      console.error("Could not fetch team leave requests:", error);

      res.status(500).json({
        message: "Could not fetch team leave requests.",
      });
    }
  },
);

app.patch(
  "/api/leaves/:id/review",
  requireAuth,
  requireManager,
  async (req: AuthRequest, res: Response) => {
    const id = getRouteParam(req.params.id);
    const { status, decisionRemark } = req.body ?? {};

    if (
      !id ||
      (status !== "approved" && status !== "rejected")
    ) {
      res.status(400).json({
        message:
          "A valid leave ID and status (approved or rejected) are required.",
      });

      return;
    }

    if (
      decisionRemark !== undefined &&
      decisionRemark !== null &&
      typeof decisionRemark !== "string"
    ) {
      res.status(400).json({
        message: "Decision remark must be a string or null.",
      });

      return;
    }

    if (
      typeof decisionRemark === "string" &&
      decisionRemark.length > 1000
    ) {
      res.status(400).json({
        message: "Decision remark must be 1000 characters or fewer.",
      });

      return;
    }

    try {
      const reviewer = await getSignedInEmployee(req.user!.email);

      if (!reviewer) {
        res.status(404).json({
          message: "Manager employee record not found.",
        });

        return;
      }

      const existing = await prisma.leaveRequest.findUnique({
        where: {
          id,
        },
        select: {
          id: true,
          employeeId: true,
          status: true,
        },
      });

      if (!existing) {
        res.status(404).json({
          message: "Leave request not found.",
        });

        return;
      }

      if (existing.employeeId === reviewer.id) {
        res.status(403).json({
          message: "You cannot review your own leave request.",
        });

        return;
      }

      const reportee = await prisma.employee.findFirst({
        where: {
          id: existing.employeeId,
          managerId: reviewer.id,
          isActive: true,
        },
        select: {
          id: true,
        },
      });

      if (!reportee) {
        res.status(403).json({
          message:
            "You can only review leave requests from your direct reportees.",
        });

        return;
      }

      if (existing.status !== "pending") {
        res.status(409).json({
          message: "Only pending leave requests can be reviewed.",
        });

        return;
      }

      const updated = await prisma.leaveRequest.updateMany({
        where: {
          id,
          status: "pending",
          employeeId: reportee.id,
        },
        data: {
          status,
          decisionRemark:
            typeof decisionRemark === "string"
              ? decisionRemark.trim() || null
              : null,
          reviewerId: reviewer.id,
          reviewedAt: new Date(),
        },
      });

      if (updated.count !== 1) {
        res.status(409).json({
          message: "This leave request has already been reviewed.",
        });

        return;
      }

      const leave = await prisma.leaveRequest.findUnique({
        where: {
          id,
        },
        include: {
          leaveType: true,
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          reviewer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      res.json({
        message: `Leave request ${status}.`,
        leave,
      });
    } catch (error) {
      console.error("Could not review leave request:", error);

      res.status(500).json({
        message: "Could not review leave request.",
      });
    }
  },
);


// --------------------------------------------------
// EMPLOYEE ONBOARDING
// --------------------------------------------------

app.get(
  "/api/onboarding",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const accessWhere = await getEmployeeAccessWhere(req.user!);

      const employees = await prisma.employee.findMany({
        where: accessWhere,
        select: {
          id: true,
        },
      });

      const employeeIds = employees.map((employee) => employee.id);

      if (employeeIds.length === 0) {
        res.json({ onboardings: [] });
        return;
      }

      const onboardings = await prisma.onboarding.findMany({
        where: {
          employeeId: {
            in: employeeIds,
          },
        },
        include: {
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              department: true,
            },
          },
          tasks: {
            orderBy: {
              sortOrder: "asc",
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      });

      res.json({ onboardings });
    } catch (error) {
      console.error("Could not fetch onboarding records:", error);

      res.status(500).json({
        message: "Could not fetch onboarding records.",
      });
    }
  },
);

app.post(
  "/api/onboarding/submissions",
  requireAuth,
  handleOnboardingUpload,
  async (req: AuthRequest, res: Response) => {
    const user = req.user!;

    if (user.role !== "employee") {
      res.status(403).json({
        message: "Only employees can submit onboarding information.",
      });
      return;
    }

    const category = req.body?.category;

    const taskTitles: Record<string, string> = {
      personal_info: "Submit personal information",
      identity_document: "Upload identity documents",
      educational_certificate: "Submit educational certificates",
      offer_letter: "Review offer letter",
    };

    if (
      typeof category !== "string" ||
      !Object.prototype.hasOwnProperty.call(taskTitles, category)
    ) {
      res.status(400).json({
        message: "Invalid onboarding submission category.",
      });
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];

    if (category === "personal_info" && files.length !== 0) {
      res.status(400).json({
        message: "Personal information must be submitted without files.",
      });
      return;
    }

    if (category !== "personal_info" && files.length === 0) {
      res.status(400).json({
        message: "Please attach at least one document.",
      });
      return;
    }

    if (category === "offer_letter" && files.length !== 1) {
      res.status(400).json({
        message: "Please upload exactly one signed offer letter.",
      });
      return;
    }

    let personalData: unknown = null;

    if (category === "personal_info") {
      try {
        personalData = JSON.parse(req.body?.data || "");
      } catch {
        res.status(400).json({
          message: "Valid personal information JSON is required.",
        });
        return;
      }

      if (
        !personalData ||
        typeof personalData !== "object" ||
        Array.isArray(personalData)
      ) {
        res.status(400).json({
          message: "Personal information must be a JSON object.",
        });
        return;
      }
    }

    const employee = await getSignedInEmployee(user.email);

    if (!employee) {
      res.status(404).json({
        message: "Active employee record not found.",
      });
      return;
    }

    const savedPaths: string[] = [];

    try {
      const onboarding = await prisma.onboarding.findUnique({
        where: {
          employeeId: employee.id,
        },
        include: {
          tasks: true,
        },
      });

      if (!onboarding) {
        res.status(404).json({
          message: "Onboarding record not found.",
        });
        return;
      }

      const task = onboarding.tasks.find(
        (item) => item.title === taskTitles[category],
      );

      if (!task) {
        res.status(404).json({
          message: "The required onboarding task was not found.",
        });
        return;
      }

      const latestSubmission =
        await prisma.onboardingSubmission.findFirst({
          where: {
            taskId: task.id,
          },
          orderBy: {
            version: "desc",
          },
          select: {
            version: true,
            status: true,
          },
        });

      if (
  latestSubmission &&
  latestSubmission.status !== "changes_requested"
) {
  res.status(409).json({
    message:
      latestSubmission.status === "submitted"
        ? "Your previous submission is still awaiting HR review."
        : "You can only resubmit after HR requests changes.",
  });
  return;
}

      const version = (latestSubmission?.version ?? 0) + 1;

      const preparedFiles = files.map((file) => {
        const detected = getOnboardingFileType(file.buffer);

        if (!detected || detected.mimeType !== file.mimetype) {
          throw new Error(
            `File type validation failed for ${file.originalname}.`,
          );
        }

        return {
          file,
          detected,
          storedFilename: `${randomUUID()}${detected.extension}`,
          originalFilename: path
            .basename(file.originalname)
            .replace(/[\r\n]/g, "")
            .slice(0, 255),
        };
      });

      await mkdir(ONBOARDING_STORAGE_DIR, {
        recursive: true,
      });

      for (const item of preparedFiles) {
        const filePath = path.join(
          ONBOARDING_STORAGE_DIR,
          item.storedFilename,
        );

        await writeFile(filePath, item.file.buffer, {
          flag: "wx",
        });

        savedPaths.push(filePath);
      }

      // OCR is informational only. The OCR utility handles its own errors,
      // so an OCR failure does not prevent a valid document upload.
      // Process files sequentially to avoid excessive CPU and memory usage.
      const ocrResults: Awaited<ReturnType<typeof extractOnboardingText>>[] = [];

      for (const item of preparedFiles) {
        ocrResults.push(
          await extractOnboardingText(
            item.file.buffer,
            item.detected.mimeType,
          ),
        );
      }

      const submission = await prisma.onboardingSubmission.create({
        data: {
          onboardingId: onboarding.id,
          taskId: task.id,
          employeeId: employee.id,
          category,
          version,
          status: "submitted",
          data: personalData as never,
          employeeComment:
            typeof req.body?.employeeComment === "string"
              ? req.body.employeeComment.slice(0, 2000)
              : null,
          documents: {
            create: preparedFiles.map((item, index) => ({
              originalFilename: item.originalFilename,
              storedFilename: item.storedFilename,
              mimeType: item.detected.mimeType,
              fileSize: item.file.size,
              ocrStatus: ocrResults[index].status,
              ocrText: ocrResults[index].text,
              ocrError: ocrResults[index].error,
              ocrCompletedAt: ocrResults[index].completedAt,
            })),
          },
        },
        include: {
          documents: {
            select: {
              id: true,
              originalFilename: true,
              mimeType: true,
              fileSize: true,
              status: true,
            },
          },
        },
      });

      res.status(201).json({
        message: "Onboarding information submitted successfully.",
        submission,
      });
    } catch (error) {
      await Promise.all(
        savedPaths.map((filePath) =>
          unlink(filePath).catch(() => undefined),
        ),
      );

      console.error("Onboarding submission failed:", error);

      res.status(400).json({
        message:
          error instanceof Error
            ? error.message
            : "Could not submit onboarding information.",
      });
    }
  },
);

app.patch(
  "/api/onboarding/tasks/:taskId",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const taskId = getRouteParam(req.params.taskId);

    if (!taskId || typeof taskId !== "string") {
      res.status(400).json({
        message: "Invalid onboarding task ID.",
      });
      return;
    }

    if (req.body?.status !== "completed") {
      res.status(400).json({
        message: "Only task completion is supported.",
      });
      return;
    }

    try {
      const task = await prisma.onboardingTask.findUnique({
        where: {
          id: taskId,
        },
        include: {
          onboarding: {
            select: {
              id: true,
              employeeId: true,
            },
          },
        },
      });

      if (!task) {
        res.status(404).json({
          message: "Onboarding task not found.",
        });
        return;
      }

      const accessWhere = await getEmployeeAccessWhere(req.user!);

      const accessibleEmployee = await prisma.employee.findFirst({
        where: {
          AND: [
            {
              id: task.onboarding.employeeId,
            },
            accessWhere,
          ],
        },
        select: {
          id: true,
        },
      });

      if (!accessibleEmployee) {
        res.status(403).json({
          message: "You cannot access this employee's onboarding.",
        });
        return;
      }

      if (task.assignedToRole !== req.user!.role) {
        res.status(403).json({
          message: `This task is assigned to ${task.assignedToRole}, not your role.`,
        });
        return;
      }
      const submissionTaskTitles = [
  "Submit personal information",
  "Upload identity documents",
  "Submit educational certificates",
  "Review offer letter",
  "Verify employee documents",
];

if (submissionTaskTitles.includes(task.title)) {
  res.status(403).json({
    message:
      "This task can only be completed through the onboarding submission and HR review process.",
  });
  return;
}
      if (task.status === "completed") {
        res.status(409).json({
          message: "This task has already been completed.",
        });
        return;
      }

      const result = await prisma.$transaction(async (tx) => {
        const updatedTask = await tx.onboardingTask.updateMany({
          where: {
            id: taskId,
            status: {
              not: "completed",
            },
          },
          data: {
            status: "completed",
            completedAt: new Date(),
          },
        });

        if (updatedTask.count !== 1) {
          throw new Error("TASK_ALREADY_COMPLETED");
        }

        const requiredTasks = await tx.onboardingTask.findMany({
          where: {
            onboardingId: task.onboarding.id,
            isRequired: true,
          },
          select: {
            status: true,
          },
        });

        const allRequiredTasksCompleted =
          requiredTasks.length > 0 &&
          requiredTasks.every(
            (item) => item.status === "completed",
          );

        const onboarding = await tx.onboarding.update({
          where: {
            id: task.onboarding.id,
          },
          data: {
            status: allRequiredTasksCompleted
              ? "completed"
              : "in_progress",
            startedAt: task.completedAt
              ? undefined
              : new Date(),
            completedAt: allRequiredTasksCompleted
              ? new Date()
              : null,
          },
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            tasks: {
              orderBy: {
                sortOrder: "asc",
              },
            },
          },
        });

        return onboarding;
      });

      res.json({
        message: "Onboarding task completed successfully.",
        onboarding: result,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "TASK_ALREADY_COMPLETED"
      ) {
        res.status(409).json({
          message: "This task has already been completed.",
        });
        return;
      }

      console.error("Could not complete onboarding task:", error);

      res.status(500).json({
        message: "Could not complete onboarding task.",
      });
    }
  },
);
app.get(
  "/api/onboarding/submissions",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const user = req.user!;

      if (user.role !== "hr" && user.role !== "employee") {
        res.status(403).json({
          message: "You cannot access onboarding submissions.",
        });
        return;
      }

      let employeeId: number | undefined;

      if (user.role === "employee") {
        const employee = await getSignedInEmployee(user.email);

        if (!employee) {
          res.status(404).json({
            message: "Active employee record not found.",
          });
          return;
        }

        employeeId = employee.id;
      }

      const submissions =
        await prisma.onboardingSubmission.findMany({
          where:
            employeeId !== undefined
              ? { employeeId }
              : {},
          orderBy: [
            { employeeId: "asc" },
            { category: "asc" },
            { version: "desc" },
          ],
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                email: true,
                department: true,
              },
            },
            task: {
              select: {
                title: true,
              },
            },
            documents: {
              select: {
                id: true,
                originalFilename: true,
                mimeType: true,
                fileSize: true,
                status: true,
                hrComment: true,
                reviewedAt: true,
                createdAt: true,
                ...(user.role === "hr"
                  ? {
                      ocrStatus: true,
                      ocrText: true,
                      ocrError: true,
                      ocrCompletedAt: true,
                    }
                  : {}),
              },
            },
          },
        });

      res.json({ submissions });
    } catch (error) {
      console.error("Could not retrieve onboarding submissions:", error);

      res.status(500).json({
        message: "Could not retrieve onboarding submissions.",
      });
    }
  },
);

// HR-only, repeatable backfill for onboarding documents uploaded before OCR was enabled.
// Processes a small batch sequentially and changes OCR metadata only.
app.post(
  "/api/onboarding/ocr/backfill",
  requireAuth,
  requireHR,
  async (_req: AuthRequest, res: Response) => {
    const BATCH_SIZE = 10;

    try {
      const pendingDocuments = await prisma.onboardingDocument.findMany({
        where: {
          ocrStatus: "pending",
        },
        orderBy: {
          createdAt: "asc",
        },
        take: BATCH_SIZE,
        select: {
          id: true,
          storedFilename: true,
          mimeType: true,
        },
      });

      let completed = 0;
      let failed = 0;
      let skipped = 0;

      for (const document of pendingDocuments) {
        // Prevent duplicate work from overlapping requests in this service process.
        if (onboardingOcrBackfillInProgress.has(document.id)) {
          skipped += 1;
          continue;
        }

        onboardingOcrBackfillInProgress.add(document.id);

        try {
          const filePath = path.resolve(
            ONBOARDING_STORAGE_DIR,
            document.storedFilename,
          );

          if (
            path.dirname(filePath) !==
            path.resolve(ONBOARDING_STORAGE_DIR)
          ) {
            throw new Error("Invalid document storage path.");
          }

          const buffer = await readFile(filePath);
          const result = await extractOnboardingText(
            buffer,
            document.mimeType,
          );

          await prisma.onboardingDocument.update({
            where: { id: document.id },
            data: {
              ocrStatus: result.status,
              ocrText: result.text,
              ocrError: result.error,
              ocrCompletedAt: result.completedAt,
            },
          });

          if (result.status === "completed") {
            completed += 1;
          } else {
            failed += 1;
          }
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message.slice(0, 1000)
              : "Could not process this stored document.";

          await prisma.onboardingDocument.update({
            where: { id: document.id },
            data: {
              ocrStatus: "failed",
              ocrText: null,
              ocrError: message,
              ocrCompletedAt: new Date(),
            },
          });

          failed += 1;
          console.error(
            `OCR backfill failed for onboarding document ${document.id}:`,
            error,
          );
        } finally {
          onboardingOcrBackfillInProgress.delete(document.id);
        }
      }

      const remaining = await prisma.onboardingDocument.count({
        where: {
          ocrStatus: "pending",
        },
      });

      res.json({
        message: "OCR backfill batch finished.",
        processed: completed + failed,
        completed,
        failed,
        skipped,
        remaining,
        batchSize: BATCH_SIZE,
      });
    } catch (error) {
      console.error("Could not run onboarding OCR backfill:", error);

      res.status(500).json({
        message: "Could not run onboarding OCR backfill.",
      });
    }
  },
);

app.patch(
  "/api/onboarding/documents/:documentId/review",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const documentId = getRouteParam(req.params.documentId);
    const status = req.body?.status;
    const comment =
      typeof req.body?.comment === "string"
        ? req.body.comment.trim()
        : "";

    if (!documentId || typeof documentId !== "string") {
      res.status(400).json({
        message: "Invalid document ID.",
      });
      return;
    }

    if (
      status !== "approved" &&
      status !== "changes_requested"
    ) {
      res.status(400).json({
        message: "Review status must be approved or changes_requested.",
      });
      return;
    }

    if (status === "changes_requested" && !comment) {
      res.status(400).json({
        message: "A comment is required when requesting changes.",
      });
      return;
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const document =
          await tx.onboardingDocument.findUnique({
            where: { id: documentId },
            include: {
              submission: {
                include: {
                  documents: true,
                },
              },
            },
          });

        if (!document) {
          throw new Error("DOCUMENT_NOT_FOUND");
        }

        if (document.status !== "submitted") {
          throw new Error("DOCUMENT_ALREADY_REVIEWED");
        }

        await tx.onboardingDocument.update({
          where: { id: documentId },
          data: {
            status,
            hrComment: comment || null,
            reviewedBy: req.user!.email,
            reviewedAt: new Date(),
          },
        });

        const updatedDocuments =
          await tx.onboardingDocument.findMany({
            where: {
              submissionId: document.submissionId,
            },
            select: {
              status: true,
            },
          });

        const submissionStatus = updatedDocuments.some(
          (item) => item.status === "changes_requested",
        )
          ? "changes_requested"
          : updatedDocuments.every(
                (item) => item.status === "approved",
              )
            ? "approved"
            : "submitted";

        const updatedSubmission =
          await tx.onboardingSubmission.update({
            where: {
              id: document.submissionId,
            },
            data: {
              status: submissionStatus,
            },
            include: {
              documents: {
                select: {
                  id: true,
                  originalFilename: true,
                  status: true,
                  hrComment: true,
                  reviewedBy: true,
                  reviewedAt: true,
                },
              },
            },
          });

        if (submissionStatus === "approved") {
          await tx.onboardingTask.update({
            where: {
              id: document.submission.taskId,
            },
            data: {
              status: "completed",
              completedAt: new Date(),
            },
          });
        }

        return updatedSubmission;
      });

      res.json({
        message:
          status === "approved"
            ? "Document approved successfully."
            : "Changes requested successfully.",
        submission: result,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "DOCUMENT_NOT_FOUND") {
          res.status(404).json({
            message: "Document not found.",
          });
          return;
        }

        if (error.message === "DOCUMENT_ALREADY_REVIEWED") {
          res.status(409).json({
            message: "This document has already been reviewed.",
          });
          return;
        }
      }

      console.error("Could not review onboarding document:", error);

      res.status(500).json({
        message: "Could not review onboarding document.",
      });
    }
  },
);


app.patch(
  "/api/onboarding/submissions/:submissionId/review",
  requireAuth,
  requireHR,
  async (req: AuthRequest, res: Response) => {
    const submissionId = getRouteParam(req.params.submissionId);
    const status = req.body?.status;
    const comment =
      typeof req.body?.comment === "string"
        ? req.body.comment.trim()
        : "";

    if (!submissionId) {
      res.status(400).json({
        message: "Invalid submission ID.",
      });
      return;
    }

    if (
      status !== "approved" &&
      status !== "changes_requested"
    ) {
      res.status(400).json({
        message: "Review status must be approved or changes_requested.",
      });
      return;
    }

    if (status === "changes_requested" && !comment) {
      res.status(400).json({
        message: "A comment is required when requesting changes.",
      });
      return;
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const submission =
          await tx.onboardingSubmission.findUnique({
            where: { id: submissionId },
            include: {
              documents: true,
            },
          });

        if (!submission) {
          throw new Error("SUBMISSION_NOT_FOUND");
        }

        if (submission.category !== "personal_info") {
          throw new Error("NOT_PERSONAL_INFORMATION");
        }

        if (submission.status !== "submitted") {
          throw new Error("SUBMISSION_ALREADY_REVIEWED");
        }

        const updatedSubmission =
          await tx.onboardingSubmission.update({
            where: { id: submissionId },
            data: {
              status,
              employeeComment:
                status === "changes_requested"
                  ? comment.slice(0, 2000)
                  : submission.employeeComment,
            },
            include: {
              employee: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              documents: true,
            },
          });

        if (status === "approved") {
          await tx.onboardingTask.update({
            where: {
              id: submission.taskId,
            },
            data: {
              status: "completed",
              completedAt: new Date(),
            },
          });
        }

        return updatedSubmission;
      });

      res.json({
        message:
          status === "approved"
            ? "Personal information approved successfully."
            : "Changes requested for personal information.",
        submission: result,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "SUBMISSION_NOT_FOUND") {
          res.status(404).json({
            message: "Submission not found.",
          });
          return;
        }

        if (error.message === "NOT_PERSONAL_INFORMATION") {
          res.status(400).json({
            message: "This endpoint is only for personal information.",
          });
          return;
        }

        if (error.message === "SUBMISSION_ALREADY_REVIEWED") {
          res.status(409).json({
            message: "This submission has already been reviewed.",
          });
          return;
        }
      }

      console.error(
        "Could not review personal information:",
        error,
      );

      res.status(500).json({
        message: "Could not review personal information.",
      });
    }
  },
);


app.get(
  "/api/onboarding/documents/:documentId/download",
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const documentId = getRouteParam(req.params.documentId);
    const user = req.user!;

    if (user.role !== "hr" && user.role !== "employee") {
      res.status(403).json({
        message: "You cannot access onboarding documents.",
      });
      return;
    }

    if (!documentId) {
      res.status(400).json({
        message: "Invalid document ID.",
      });
      return;
    }

    try {
      const document =
        await prisma.onboardingDocument.findUnique({
          where: { id: documentId },
          include: {
            submission: {
              select: {
                employeeId: true,
              },
            },
          },
        });

      if (!document) {
        res.status(404).json({
          message: "Document not found.",
        });
        return;
      }

      if (user.role === "employee") {
        const employee = await getSignedInEmployee(user.email);

        if (!employee) {
          res.status(404).json({
            message: "Active employee record not found.",
          });
          return;
        }

        if (employee.id !== document.submission.employeeId) {
          res.status(403).json({
            message: "You can only download your own documents.",
          });
          return;
        }
      }

      const filePath = path.resolve(
        ONBOARDING_STORAGE_DIR,
        document.storedFilename,
      );

      if (
        path.dirname(filePath) !==
        path.resolve(ONBOARDING_STORAGE_DIR)
      ) {
        res.status(400).json({
          message: "Invalid document storage path.",
        });
        return;
      }

      const fileBuffer = await readFile(filePath);

      res.setHeader("Content-Type", document.mimeType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(
          document.originalFilename,
        )}`,
      );
      res.setHeader("Content-Length", fileBuffer.length);
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.send(fileBuffer);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        res.status(404).json({
          message: "Stored document file not found.",
        });
        return;
      }

      console.error("Could not download onboarding document:", error);

      res.status(500).json({
        message: "Could not download onboarding document.",
      });
    }
  },
);

// --------------------------------------------------
// START SERVER
// --------------------------------------------------

app.listen(PORT, () => {
  console.log(
    `Employee Service running at http://localhost:${PORT}`,
  );
});
