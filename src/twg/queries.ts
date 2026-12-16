// Persisted Cypher queries for the Teamwork Graph (Preview). New apps can't send raw Cypher: each
// query is registered once (scripts/twg-register.ts) and executed by its queryKey via `customQuery`.
// Registered queries are immutable, so changing the text here means re-running the script, which
// writes the new key to queryKeys.json.
//
// Relationship names come from the TWG relationship reference. Created/owned edges are canonical;
// updated/contributed/assigned are activity edges with a 30-day TTL, so recent work shows up too.

export type QueryName = 'issuePeople' | 'pagePeople' | 'issueGoals' | 'issueRelated' | 'pageRelated';

export const QUERIES: Record<QueryName, { cypher: string; params: { name: string; type: 'ARI'; required: boolean }[] }> = {
  issuePeople: {
    cypher:
      'MATCH (user:AtlassianUser)-[:atlassian_user_created_jira_work_item|atlassian_user_reported_jira_work_item|atlassian_user_assigned_jira_work_item|atlassian_user_contributed_to_jira_work_item]->(item:JiraWorkItem {ari: $id}) RETURN user LIMIT 25',
    params: [{ name: 'id', type: 'ARI', required: true }],
  },
  pagePeople: {
    cypher:
      'MATCH (user:AtlassianUser)-[:atlassian_user_created_confluence_page|atlassian_user_owns_confluence_page|atlassian_user_updated_confluence_page|atlassian_user_contributed_to_confluence_page]->(page:ConfluencePage {ari: $id}) RETURN user LIMIT 25',
    params: [{ name: 'id', type: 'ARI', required: true }],
  },
  issueGoals: {
    cypher: 'MATCH (item:JiraWorkItem {ari: $id})-[:jira_work_item_contributes_to_atlassian_goal]->(goal:AtlassianGoal) RETURN goal LIMIT 10',
    params: [{ name: 'id', type: 'ARI', required: true }],
  },
  // Work linked to a guardrail's own issue: issue links, blockers and children, either direction.
  issueRelated: {
    cypher:
      'MATCH (item:JiraWorkItem {ari: $id})-[:jira_work_item_links_jira_work_item|jira_work_item_blocks_jira_work_item|jira_work_item_has_child_jira_work_item]-(other:JiraWorkItem) RETURN other LIMIT 15',
    params: [{ name: 'id', type: 'ARI', required: true }],
  },
  // Work items a guardrail's Confluence page links to (smart links and issue macros).
  pageRelated: {
    cypher: 'MATCH (page:ConfluencePage {ari: $id})-[:content_entity_links_entity]->(item:JiraWorkItem) RETURN item LIMIT 15',
    params: [{ name: 'id', type: 'ARI', required: true }],
  },
};
