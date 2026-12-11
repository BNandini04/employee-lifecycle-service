import { readFile, unlink } from "node:fs/promises";
import { basename } from "node:path";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { AppError } from "../../utils/AppError";
import { createPageMeta } from "../../utils/pagination";
import { ensureDocumentUploadRoot, storedDocumentAbsolutePath, storedDocumentExists } from "./document.storage";
import { documentTypeSchema, listDocumentsSchema, verifyDocumentSchema } from "./document.schemas";
import { assertEmployeeAvailable, createDocument, getDocument, listEmployeeDocuments, verifyDocument } from "./document.service";

const acceptedMimeTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
const maxFileSize = 5 * 1024 * 1024;
const idSchema = z.string().min(1);
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => {
      void ensureDocumentUploadRoot().then(
        (root) => callback(null, root),
        (error: Error) => callback(error, ""),
      );
    },
    filename: (_req, file, callback) => {
      const extension = file.mimetype === "application/pdf" ? ".pdf" : file.mimetype === "image/jpeg" ? ".jpg" : ".png";
      callback(null, `${randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: maxFileSize, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Only PDF, JPEG, and PNG files are supported"));
      return;
    }
    callback(null, true);
  },
});

function multerError(error: unknown): unknown {
  if (!(error instanceof multer.MulterError)) return error;
  if (error.code === "LIMIT_FILE_SIZE") {
    return new AppError(413, "FILE_TOO_LARGE", "File must be no larger than 5 MB");
  }
  return new AppError(400, "VALIDATION_ERROR", "Invalid multipart upload");
}

function detectSignature(bytes: Buffer): string | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  return null;
}

async function discardUpload(path?: string) {
  if (!path) return;
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("Could not remove failed upload", error);
  }
}

export const documentRouter = Router();

documentRouter.post("/employees/:id/documents", async (req, res, next) => {
  const employeeId = idSchema.parse(req.params.id);
  await assertEmployeeAvailable(employeeId);
  upload.single("file")(req, res, (error) => {
    if (error) {
      next(multerError(error));
      return;
    }
    next();
  });
}, async (req, res) => {
  const file = req.file;
  if (!file) throw new AppError(400, "VALIDATION_ERROR", "A file is required", [{ path: "file", message: "File is required" }]);

  try {
    const typeResult = documentTypeSchema.safeParse(req.body.doc_type);
    if (!typeResult.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid document type", [
        { path: "doc_type", message: "A supported document type is required" },
      ]);
    }
    const signatureType = detectSignature(await readFile(file.path));
    if (!signatureType || signatureType !== file.mimetype) {
      throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "File contents do not match a supported declared file type");
    }

    const document = await createDocument({
      employeeId: req.params.id,
      type: typeResult.data,
      fileName: file.originalname,
      storagePath: file.filename,
      mimeType: file.mimetype,
      fileSize: file.size,
    });
    res.status(201).json({ data: document });
  } catch (error) {
    await discardUpload(file.path);
    throw error;
  }
});

documentRouter.get("/employees/:id/documents", async (req, res) => {
  const employeeId = idSchema.parse(req.params.id);
  const query = listDocumentsSchema.parse(req.query);
  const result = await listEmployeeDocuments(employeeId, query);
  res.json({ data: result.data, meta: createPageMeta(query.page, query.page_size, result.total) });
});

documentRouter.patch("/documents/:id", async (req, res) => {
  const id = idSchema.parse(req.params.id);
  if (typeof req.body?.verified_by !== "string" || req.body.verified_by.trim().length === 0) {
    throw new AppError(409, "VERIFIER_REQUIRED", "A non-empty verified_by value is required");
  }
  const input = verifyDocumentSchema.parse(req.body);
  const document = await verifyDocument(id, input);
  res.json({ data: document });
});

documentRouter.get("/documents/:id/download", async (req, res, next) => {
  const id = idSchema.parse(req.params.id);
  const document = await getDocument(id);
  const filePath = storedDocumentAbsolutePath(document.storagePath);
  if (!filePath || !(await storedDocumentExists(document.storagePath))) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "Document file was not found");
  }
  const safeName = basename(document.fileName).replace(/[\\/\r\n"']/g, "_") || "document";
  res.type(document.mimeType);
  res.download(filePath, safeName, (error) => {
    if (error) next(new AppError(404, "RESOURCE_NOT_FOUND", "Document file was not found"));
  });
});
