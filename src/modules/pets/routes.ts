import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { ApiRouter } from '../../openapi/route.js';
import {
  CreatePetBody,
  PetIdParams,
  PetSchema,
  PhotoUploadBody,
  PhotoUploadSchema,
  SetPhotoBody,
  UpdatePetBody,
} from './schemas.js';
import { createPetsService } from './service.js';

export function registerPetRoutes(api: ApiRouter, deps: Deps) {
  const pets = createPetsService(deps);
  const tags = ['pets'];

  api.route({
    method: 'get',
    path: '/v1/pets',
    tags,
    summary: 'List my pets',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(PetSchema) }),
    handler: async ({ actor }) => ({ items: await pets.listMine(actor) }),
  });

  api.route({
    method: 'post',
    path: '/v1/pets',
    tags,
    summary: 'Add a pet',
    auth: 'user',
    body: CreatePetBody,
    status: 201,
    response: PetSchema,
    errors: [409],
    handler: ({ actor, body }) => pets.create(actor, body),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId',
    tags,
    summary: 'Get one of my pets',
    auth: 'user',
    params: PetIdParams,
    status: 200,
    response: PetSchema,
    errors: [404],
    handler: ({ actor, params }) => pets.get(actor, params.petId),
  });

  api.route({
    method: 'patch',
    path: '/v1/pets/:petId',
    tags,
    summary: 'Update a pet',
    description: 'Send null to clear an optional field.',
    auth: 'user',
    params: PetIdParams,
    body: UpdatePetBody,
    status: 200,
    response: PetSchema,
    errors: [404, 409],
    handler: ({ actor, params, body }) => pets.update(actor, params.petId, body),
  });

  api.route({
    method: 'delete',
    path: '/v1/pets/:petId',
    tags,
    summary: 'Remove a pet',
    description: 'Soft delete; releases the microchip number and deletes the photo.',
    auth: 'user',
    params: PetIdParams,
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => pets.remove(actor, params.petId),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/photo/upload-url',
    tags,
    summary: 'Get a signed URL to upload a pet photo',
    description:
      'Upload with PUT and the returned headers (type and exact size are signed), then call PUT /v1/pets/{petId}/photo.',
    auth: 'user',
    params: PetIdParams,
    body: PhotoUploadBody,
    status: 201,
    response: PhotoUploadSchema,
    errors: [404],
    handler: ({ actor, params, body }) => pets.createPhotoUpload(actor, params.petId, body.contentType, body.sizeBytes),
  });

  api.route({
    method: 'put',
    path: '/v1/pets/:petId/photo',
    tags,
    summary: 'Attach an uploaded photo',
    auth: 'user',
    params: PetIdParams,
    body: SetPhotoBody,
    status: 200,
    response: PetSchema,
    errors: [404],
    handler: ({ actor, params, body }) => pets.setPhoto(actor, params.petId, body.key),
  });

  api.route({
    method: 'delete',
    path: '/v1/pets/:petId/photo',
    tags,
    summary: 'Remove the pet photo',
    auth: 'user',
    params: PetIdParams,
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => pets.removePhoto(actor, params.petId),
  });
}
