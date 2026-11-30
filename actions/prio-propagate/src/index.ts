import { createDeps, input, main } from '../../../lib/runtime.ts'
import { propagatePrio } from './propagate.ts'

void main(async () => {
  await propagatePrio(createDeps(input('token')), {
    issueNodeId: input('issue_node_id'),
    fieldName: input('field_name'),
    sourceRepository: input('source_repository'),
    projectId: input('project_id'),
    maxWrites: Number.parseInt(input('max_writes') || '100', 10),
    dryRun: input('dry_run') === 'true',
    debug: input('debug') === 'true'
  })
})
