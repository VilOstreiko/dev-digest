import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AgentContext,
  ContextDocumentContent,
  ContextDocumentList,
  SetContextInput,
  SkillContext,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const DocumentQuery = z.object({ path: z.string().min(1) });
const RepoQuery = z.object({ repo_id: z.string().uuid() });

export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.projectContextService;

  app.get(
    '/repos/:id/context',
    { schema: { params: IdParams, response: { 200: ContextDocumentList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.list(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/context/document',
    {
      schema: {
        params: IdParams,
        querystring: DocumentQuery,
        response: { 200: ContextDocumentContent },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.document(workspaceId, req.params.id, req.query.path);
    },
  );

  app.get(
    '/agents/:id/context',
    { schema: { params: IdParams, querystring: RepoQuery, response: { 200: AgentContext } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getAgentContext(workspaceId, req.params.id, req.query.repo_id);
    },
  );

  app.put(
    '/agents/:id/context',
    { schema: { params: IdParams, body: SetContextInput, response: { 200: AgentContext } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const { repo_id, paths } = req.body;
      return service.setAgentContext(workspaceId, req.params.id, repo_id, paths);
    },
  );

  app.get(
    '/skills/:id/context',
    { schema: { params: IdParams, querystring: RepoQuery, response: { 200: SkillContext } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getSkillContext(workspaceId, req.params.id, req.query.repo_id);
    },
  );

  app.put(
    '/skills/:id/context',
    { schema: { params: IdParams, body: SetContextInput, response: { 200: SkillContext } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const { repo_id, paths } = req.body;
      return service.setSkillContext(workspaceId, req.params.id, repo_id, paths);
    },
  );
}
