import { describe, it, expect } from 'vitest';
import { resourceLink } from './activity.js';

describe('resourceLink repository navigation', () => {
  const base = '/workspace/projects/test-project';

  it('uses query parameter instead of fragment for repository links', () => {
    expect(resourceLink(base, 'repository', 'abc123')).toBe(`${base}/repositories?repo=abc123`);
  });

  it('constructs a usable URL for existing repository', () => {
    const link = resourceLink(base, 'repository', 'existing-repo-id');
    expect(link).toContain('/repositories?repo=existing-repo-id');
    // The Repositories page can detect ?repo=existing-repo-id and highlight it
  });

  it('constructs a usable URL for removed repository (missing from list)', () => {
    const link = resourceLink(base, 'repository', 'removed-repo-id');
    expect(link).toContain('/repositories?repo=removed-repo-id');
    // Page will detect missing repo and show unavailable-resource notice
  });

  it('constructs a usable URL for unknown repository', () => {
    const link = resourceLink(base, 'repository', 'unknown-id-xyz');
    expect(link).toContain('/repositories?repo=unknown-id-xyz');
    // Same unavailable-resource handling applies
  });

  it('does not use fragment links (regression: old broken behavior)', () => {
    const link = resourceLink(base, 'repository', 'repo-123');
    expect(link).not.toContain('#repository-');
  });
});
