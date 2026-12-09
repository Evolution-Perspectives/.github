import { createDeps, input, main } from '../../../lib/runtime.ts'
import { DEFAULT_GRACE_SECONDS, closeStateSync } from './sync.ts'

void main(async () => {
  const grace = input('reopen_grace_seconds')
  await closeStateSync(createDeps(input('token')), {
    issueNodeId: input('issue_node_id'),
    fieldName: input('field_name'),
    sourceRepository: input('source_repository'),
    dryRun: input('dry_run') === 'true',
    debug: input('debug') === 'true',
    reopenGraceSeconds: grace === '' ? DEFAULT_GRACE_SECONDS : Number(grace)
  })
})
