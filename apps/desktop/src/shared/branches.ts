/** Long-lived branches that bulk cleanup never deletes, whatever the provider says about them. */
export const isPermanentBranch = (name: string) => /^(main|master|develop|dev|staging|production)$|^(dev|release)[-/]/.test(name);
/** Feature and bug fix branches are ticked for you; any other deletable branch can be added by hand. */
export const isCleanupCandidate = (b: { branch: string; locked?: boolean }) => !b.locked && /^(feature|feat|bugfix|fix)\//.test(b.branch);
