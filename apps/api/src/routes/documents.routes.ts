import path from "node:path";
import type {
  ApiErrorResponse,
  DocumentConflictResponse,
  DocumentResponse,
  DocumentsListResponse,
  OkResponse,
} from "@docchat/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer, { MulterError } from "multer";
import { z } from "zod";
import { getAuthenticatedUserId } from "../middleware/auth.middleware.js";
import { documentsRepo, documentVersionsRepo } from "../repos/index.js";
import { toDocumentDto } from "../repos/documents.repo.js";
import { deleteStoredFile, readStoredFile, saveUserFile } from "../services/file-storage.service.js";
import {
  computeSha256,
  detectAndValidateFile,
  InvalidFileError,
  MAX_UPLOAD_BYTES,
  sanitizeOriginalFilename,
} from "../services/file-validation.service.js";
import { ingestDocumentVersion } from "../services/ingestion.service.js";

const documentIdParamsSchema = z.object({
  id: z.string().uuid("Invalid document id"),
});

const uploadBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
}).single("file");

function handleFileUpload(
  req: Request,
  res: Response<ApiErrorResponse>,
  next: NextFunction
): void {
  upload(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "File exceeds maximum size of 25MB" });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }

    next(err);
  });
}

export const documentsRouter = Router();

documentsRouter.get(
  "/",
  async (
    req: Request,
    res: Response<DocumentsListResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const rows = await documentsRepo.listWithVersionMeta(userId);
      res.json({
        documents: rows.map((r) => toDocumentDto(r.document, r.versionMeta)),
      });
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.get(
  "/:id",
  async (
    req: Request,
    res: Response<DocumentResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = documentIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid document id" });
        return;
      }

      const row = await documentsRepo.getByIdWithVersionMeta(
        userId,
        parsedParams.data.id
      );
      if (!row) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      res.json({ document: toDocumentDto(row.document, row.versionMeta) });
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.get(
  "/:id/file",
  async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = documentIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid document id" });
        return;
      }

      const doc = await documentsRepo.getById(userId, parsedParams.data.id);
      if (!doc) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      if (!doc.currentVersionId) {
        res.status(404).json({ error: "No file version available" });
        return;
      }

      const version = await documentVersionsRepo.getById(
        userId,
        doc.currentVersionId
      );
      if (!version) {
        res.status(404).json({ error: "File version not found" });
        return;
      }

      let buffer: Buffer;
      try {
        buffer = await readStoredFile(userId, version.filePath);
      } catch {
        res.status(404).json({ error: "File not found on disk" });
        return;
      }

      res.setHeader("Content-Type", doc.mimeType);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${encodeURIComponent(doc.originalFilename)}"`
      );
      res.setHeader("Content-Length", String(buffer.length));
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.post(
  "/",
  handleFileUpload,
  async (
    req: Request,
    res: Response<
      DocumentResponse | DocumentConflictResponse | ApiErrorResponse
    >,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);

      if (!req.file) {
        res.status(400).json({ error: "File is required" });
        return;
      }

      const parsedBody = uploadBodySchema.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        res.status(400).json({
          error: "Invalid upload metadata",
          details: parsedBody.error.flatten().fieldErrors,
        });
        return;
      }

      const originalFilename = sanitizeOriginalFilename(req.file.originalname);

      let detected;
      try {
        detected = detectAndValidateFile(req.file.buffer, originalFilename);
      } catch (err: unknown) {
        if (err instanceof InvalidFileError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }

      const fileHash = computeSha256(req.file.buffer);
      const existingByHash = await documentsRepo.findByCurrentFileHash(
        userId,
        fileHash
      );
      if (existingByHash) {
        res.json({
          document: toDocumentDto(existingByHash),
          deduplicated: true,
        });
        return;
      }

      const existingByName = await documentsRepo.findByOriginalFilename(
        userId,
        originalFilename
      );
      if (existingByName) {
        res.status(409).json({
          error: "A document with this filename already exists",
          existingDocumentId: existingByName.id,
        });
        return;
      }

      const derivedTitle =
        parsedBody.data.title ??
        (path.parse(originalFilename).name || originalFilename);

      const filePath = await saveUserFile(userId, req.file.buffer);
      let created;
      try {
        created = await documentsRepo.createWithInitialVersion(userId, {
          title: derivedTitle,
          originalFilename,
          mimeType: detected.mimeType,
          filePath,
          fileHash,
        });
      } catch (err) {
        await deleteStoredFile(userId, filePath).catch(() => {});
        throw err;
      }

      void ingestDocumentVersion(
        userId,
        created.document.id,
        created.version.id
      );

      res.status(201).json({ document: toDocumentDto(created.document) });
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.post(
  "/:id/versions",
  handleFileUpload,
  async (
    req: Request,
    res: Response<DocumentResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = documentIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid document id" });
        return;
      }

      const existingDoc = await documentsRepo.getById(
        userId,
        parsedParams.data.id
      );
      if (!existingDoc) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      if (existingDoc.status === "processing") {
        res.status(409).json({ error: "Document is already processing" });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: "File is required" });
        return;
      }

      const originalFilename = sanitizeOriginalFilename(req.file.originalname);

      let detected;
      try {
        detected = detectAndValidateFile(req.file.buffer, originalFilename);
      } catch (err: unknown) {
        if (err instanceof InvalidFileError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }

      const fileHash = computeSha256(req.file.buffer);
      if (existingDoc.currentVersionId && existingDoc.status !== "failed") {
        const currentVersion = await documentVersionsRepo.getById(
          userId,
          existingDoc.currentVersionId
        );
        if (currentVersion && currentVersion.fileHash === fileHash) {
          res.json({
            document: toDocumentDto(existingDoc),
            deduplicated: true,
          });
          return;
        }
      }

      const filePath = await saveUserFile(userId, req.file.buffer);
      let started;
      try {
        started = await documentsRepo.startNewVersion(userId, existingDoc.id, {
          filePath,
          fileHash,
          mimeType: detected.mimeType,
        });
      } catch (err) {
        await deleteStoredFile(userId, filePath).catch(() => {});
        throw err;
      }

      if (!started) {
        await deleteStoredFile(userId, filePath).catch(() => {});
        res.status(404).json({ error: "Document not found" });
        return;
      }

      void ingestDocumentVersion(
        userId,
        started.document.id,
        started.version.id
      );

      res.status(202).json({ document: toDocumentDto(started.document) });
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.post(
  "/:id/retry",
  async (
    req: Request,
    res: Response<DocumentResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = documentIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid document id" });
        return;
      }

      const doc = await documentsRepo.getById(userId, parsedParams.data.id);
      if (!doc) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      if (doc.status !== "failed") {
        res.status(409).json({ error: "Only failed documents can be retried" });
        return;
      }

      const latestVersion = await documentVersionsRepo.getLatestByDocument(
        userId,
        doc.id
      );
      if (!latestVersion) {
        res.status(404).json({ error: "No file version available to retry" });
        return;
      }

      const updated = await documentsRepo.updateStatus(userId, doc.id, {
        status: "processing",
        errorMessage: null,
      });
      if (!updated) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      void ingestDocumentVersion(userId, updated.id, latestVersion.id);

      res.status(202).json({
        document: toDocumentDto(updated, {
          versionNumber: latestVersion.versionNumber,
          pageCount: latestVersion.pageCount,
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.delete(
  "/:id",
  async (
    req: Request,
    res: Response<OkResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = documentIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid document id" });
        return;
      }

      const doc = await documentsRepo.getById(userId, parsedParams.data.id);
      if (!doc) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      const versions = await documentVersionsRepo.listByDocument(
        userId,
        doc.id
      );

      const deleted = await documentsRepo.deleteById(userId, doc.id);
      if (!deleted) {
        res.status(404).json({ error: "Document not found" });
        return;
      }

      await Promise.all(
        versions.map((v) =>
          deleteStoredFile(userId, v.filePath).catch(() => {})
        )
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
