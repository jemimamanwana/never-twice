// Confluence writes for ADR pages, as the person recording the decision: the page is theirs, and
// it only lands in spaces they can create pages in.
import api, { route } from '@forge/api';
import type { AdrWriter } from '../adr/publish';

const conf = () => api.asUser();

export function adrWriterAsUser(siteUrl: string): AdrWriter {
  return {
    async spaceId(key) {
      const res = await conf().requestConfluence(route`/wiki/api/v2/spaces?keys=${key}&limit=1`);
      if (!res.ok) return undefined;
      return (await res.json()).results?.[0]?.id;
    },
    async parentOf(pageId) {
      const res = await conf().requestConfluence(route`/wiki/api/v2/pages/${pageId}`);
      return res.ok ? (await res.json()).parentId ?? undefined : undefined;
    },
    async create({ spaceId, parentId, title, adf }) {
      const res = await conf().requestConfluence(route`/wiki/api/v2/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          spaceId, status: 'current', title, ...(parentId ? { parentId } : {}),
          body: { representation: 'atlas_doc_format', value: JSON.stringify(adf) },
        }),
      });
      if (!res.ok) {
        // Status only: the body can echo page content.
        throw new Error(res.status === 403 || res.status === 401
          ? 'You don’t have permission to create pages in that space, so no ADR page was created.'
          : `Confluence refused the ADR page (HTTP ${res.status}).`);
      }
      const page = await res.json();
      const base = page._links?.base ?? `${siteUrl}/wiki`;
      return { id: String(page.id), url: page._links?.webui ? `${base}${page._links.webui}` : `${siteUrl}/wiki/pages/viewpage.action?pageId=${page.id}` };
    },
  };
}
