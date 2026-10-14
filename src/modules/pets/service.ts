import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Pet } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { revokeAllGrants } from '../records/grants.service.js';
import { closeOpenReportsForPets } from '../rewards/service.js';
import type { Actor } from '../../middleware/authenticate.js';
import { assertCustodian } from './custody.js';
import { PHOTO_CONTENT_TYPES, PHOTO_MAX_BYTES, type CreatePetBody, type UpdatePetBody } from './schemas.js';

const PHOTO_URL_TTL_SEC = 300;
const UPLOAD_URL_TTL_SEC = 600;
const EXTENSIONS: Record<(typeof PHOTO_CONTENT_TYPES)[number], string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

const photoPrefix = (petId: string) => `pets/${petId}/photo/`;
const toDate = (d: string | null | undefined) =>
  d === undefined ? undefined : d === null ? null : new Date(`${d}T00:00:00Z`);

export function createPetsService(deps: Deps) {
  const { db, storage } = deps;
  async function toDto(p: Pet) {
    return {
      id: p.id,
      ownerId: p.ownerId,
      organizationId: p.organizationId,
      listedForSponsorship: p.listedForSponsorship,
      name: p.name,
      species: p.species,
      breed: p.breed,
      sex: p.sex,
      neutered: p.neutered,
      dateOfBirth: p.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      dobIsEstimate: p.dobIsEstimate,
      microchipNumber: p.microchipNumber,
      emergencyAccessAllowed: p.emergencyAccessAllowed,
      photoUrl: p.photoKey ? await storage.presignDownload(p.photoKey, PHOTO_URL_TTL_SEC) : null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  async function loadManaged(actor: Actor, petId: string) {
    const pet = await db.pet.findUnique({ where: { id: petId } });
    await assertCustodian(db, actor, pet);
    return pet!;
  }

  return {
    /** All of the owner's pets. No limit on how many pets one person owns. */
    async listMine(actor: Actor) {
      const pets = await db.pet.findMany({
        where: { ownerId: actor.id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      });
      return Promise.all(pets.map(toDto));
    },

    /** Creates a pet owned by the actor, or (custody.organizationId) held by an organization. */
    async create(actor: Actor, input: z.infer<typeof CreatePetBody>, custody?: { organizationId: string }) {
      const pet = await db.pet.create({
        data: {
          id: newId(),
          ownerId: custody ? null : actor.id,
          organizationId: custody?.organizationId ?? null,
          name: input.name,
          species: input.species,
          breed: input.breed ?? null,
          sex: input.sex,
          neutered: input.neutered ?? null,
          dateOfBirth: toDate(input.dateOfBirth) ?? null,
          dobIsEstimate: input.dobIsEstimate,
          microchipNumber: input.microchipNumber ?? null,
          emergencyAccessAllowed: input.emergencyAccessAllowed,
        },
      });
      return toDto(pet);
    },

    get: async (actor: Actor, petId: string) => toDto(await loadManaged(actor, petId)),

    async listForOrganization(organizationId: string) {
      const pets = await db.pet.findMany({ where: { organizationId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
      return Promise.all(pets.map(toDto));
    },

    async update(actor: Actor, petId: string, patch: z.infer<typeof UpdatePetBody>) {
      const current = await loadManaged(actor, petId);
      if (patch.listedForSponsorship && !current.organizationId) {
        throw new AppError(400, 'validation_failed', 'Only pets held by an organization can be listed for sponsorship');
      }
      const { dateOfBirth, ...rest } = patch;
      const dob = toDate(dateOfBirth);
      // A duplicate microchip surfaces as 409 microchip_taken via the error handler.
      const pet = await db.pet.update({
        where: { id: petId },
        data: { ...rest, ...(dob !== undefined ? { dateOfBirth: dob } : {}) },
      });
      return toDto(pet);
    },

    /**
     * Soft delete. The microchip number is released (so the animal can be
     * re-registered, e.g. after rehoming), clinic access is revoked and the
     * photo is deleted. Medical records stay with the clinics that wrote them.
     */
    async remove(actor: Actor, petId: string) {
      const pet = await loadManaged(actor, petId);
      await db.pet.update({
        where: { id: petId },
        data: { deletedAt: new Date(), microchipNumber: null, photoKey: null },
      });
      await revokeAllGrants(db, [petId], 'pet deleted by owner');
      await closeOpenReportsForPets(deps, [petId]);
      if (pet.photoKey) await storage.delete(pet.photoKey);
    },

    async createPhotoUpload(
      actor: Actor,
      petId: string,
      contentType: (typeof PHOTO_CONTENT_TYPES)[number],
      sizeBytes: number,
    ) {
      await loadManaged(actor, petId);
      const key = `${photoPrefix(petId)}${newId()}.${EXTENSIONS[contentType]}`;
      const upload = await storage.presignUpload(key, contentType, sizeBytes, UPLOAD_URL_TTL_SEC);
      return {
        key,
        upload: { ...upload, expiresAt: upload.expiresAt.toISOString() },
      };
    },

    /** Attaches an uploaded photo after checking the object exists and is acceptable. */
    async setPhoto(actor: Actor, petId: string, key: string) {
      const pet = await loadManaged(actor, petId);
      if (!key.startsWith(photoPrefix(petId)) || key.includes('..'))
        throw new AppError(400, 'upload_not_found', 'Key does not belong to this pet');
      const object = await storage.head(key);
      const typeOk = (PHOTO_CONTENT_TYPES as readonly string[]).includes(object?.contentType ?? '');
      if (!object || !typeOk || object.sizeBytes > PHOTO_MAX_BYTES) throw new AppError(400, 'upload_not_found');
      const updated = await db.pet.update({
        where: { id: petId },
        data: { photoKey: key },
      });
      if (pet.photoKey && pet.photoKey !== key) await storage.delete(pet.photoKey);
      return toDto(updated);
    },

    async removePhoto(actor: Actor, petId: string) {
      const pet = await loadManaged(actor, petId);
      if (!pet.photoKey) return;
      await db.pet.update({ where: { id: petId }, data: { photoKey: null } });
      await storage.delete(pet.photoKey);
    },
  };
}
