import { Request, Response } from 'express';
import { unlink } from 'fs/promises';
import { prisma } from '../configs/prisma';
import cloudinary from '../configs/cloudinary';

/**
 * Project gallery (Portfolio.images): the screenshots shown after the cover image on the public
 * case study, in display order. Stored as JSON: [{ url, alt, caption, width, height }].
 *
 * - Create/update accept an optional `images` field (a JSON string in multipart forms, or an
 *   array in JSON bodies) to edit, reorder or remove items. When the field is absent the list is
 *   left untouched, so older admin clients never wipe it.
 * - New images are uploaded one per request (POST /api/portofolios/:id/images) because serverless
 *   request bodies are limited to a few MB.
 */
export type PortfolioImage = {
  url: string;
  alt: string;
  caption: string | null;
  width: number | null;
  height: number | null;
};

export const MAX_IMAGES = 12;
const MAX_TEXT = 300;

export class ImagesInputError extends Error {}

const text = (value: unknown, max = MAX_TEXT) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';
const dimension = (value: unknown) => {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number > 0 && number < 100_000
    ? number
    : null;
};

function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** One stored item, or null when it has no usable https URL. */
export function toImage(value: unknown): PortfolioImage | null {
  if (typeof value === 'string') {
    const url = httpsUrl(value);
    return url ? { url, alt: '', caption: null, width: null, height: null } : null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const url = httpsUrl(record.url ?? record.src);
  if (!url) return null;
  return {
    url,
    alt: text(record.alt),
    caption: text(record.caption) || null,
    width: dimension(record.width),
    height: dimension(record.height),
  };
}

/** The images currently stored on a row (tolerates anything already in the column). */
export function storedImages(value: unknown): PortfolioImage[] {
  return Array.isArray(value) ? value.map(toImage).filter((item): item is PortfolioImage => item !== null) : [];
}

/**
 * Parses the optional `images` field of a create/update request.
 * Returns undefined when the field is absent (leave the stored list as it is).
 */
export function parseImagesField(value: unknown): PortfolioImage[] | undefined {
  if (value === undefined) return undefined;
  let list: unknown = value;
  if (typeof value === 'string') {
    if (!value.trim()) return [];
    try {
      list = JSON.parse(value);
    } catch {
      throw new ImagesInputError('images must be a JSON array');
    }
  }
  if (!Array.isArray(list)) throw new ImagesInputError('images must be a JSON array');
  if (list.length > MAX_IMAGES) throw new ImagesInputError(`A project can have at most ${MAX_IMAGES} gallery images`);
  const images = list.map(toImage);
  if (images.some((item) => item === null)) throw new ImagesInputError('Every image needs an https url');
  // The same URL twice is kept once.
  const seen = new Set<string>();
  return (images as PortfolioImage[]).filter((item) => !seen.has(item.url) && seen.add(item.url));
}

/** POST /api/portofolios/:id/images — uploads one gallery image and appends it. */
export async function addPortfolioImage(req: Request, res: Response): Promise<void> {
  const file = req.file;
  try {
    const id = String(req.params.id);
    if (!file) {
      res.status(400).json({ success: false, error: 'Image is required' });
      return;
    }
    const project = await prisma.portfolio.findUnique({ where: { id } });
    if (!project) {
      res.status(404).json({ success: false, error: 'Not Found' });
      return;
    }
    const images = storedImages(project.images);
    if (images.length >= MAX_IMAGES) {
      res.status(400).json({ success: false, error: `A project can have at most ${MAX_IMAGES} gallery images` });
      return;
    }
    const result = await cloudinary.uploader.upload(file.path, { folder: 'Porto/gallery' });
    const image: PortfolioImage = {
      url: result.secure_url,
      alt: text(req.body?.alt),
      caption: text(req.body?.caption) || null,
      width: dimension(result.width),
      height: dimension(result.height),
    };
    const data = await prisma.portfolio.update({
      where: { id },
      data: { images: [...images, image] },
    });
    res.status(201).json({ success: true, data, image });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Image upload failed' });
  } finally {
    if (file) await unlink(file.path).catch(() => {});
  }
}
