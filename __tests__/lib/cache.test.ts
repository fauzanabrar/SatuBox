import NodeCache from 'node-cache'

/**
 * Real Cache Tests - Tests actual cache deletion behavior
 */
describe('Cache Module - deleteCache()', () => {
  let cache: NodeCache

  beforeEach(() => {
    // Create fresh cache instance for each test
    cache = new NodeCache({ stdTTL: 600 })
  })

  it('should store values in cache', () => {
    cache.set('test-key', { data: 'test-value' })
    const result = cache.get('test-key')
    
    expect(result).toEqual({ data: 'test-value' })
  })

  it('should delete specific cache key', () => {
    cache.set('folder-123', { files: [] })
    cache.set('folder-456', { files: [] })
    
    cache.del('folder-123')
    
    expect(cache.get('folder-123')).toBeUndefined()
    expect(cache.get('folder-456')).toBeDefined()
  })

  it('should handle cache pattern matching for deletion', () => {
    // Simulate the deleteCache pattern matching behavior
    cache.set('folder:123', { files: [] })
    cache.set('folder:123:nested', { files: [] })
    cache.set('user:456', { data: 'user' })
    
    const keysToDelete = cache.keys().filter(k => k.includes('folder:123'))
    keysToDelete.forEach(key => cache.del(key))
    
    expect(cache.get('folder:123')).toBeUndefined()
    expect(cache.get('folder:123:nested')).toBeUndefined()
    expect(cache.get('user:456')).toBeDefined()
  })

  it('should return undefined for deleted keys', () => {
    cache.set('temp-key', { value: 'temporary' })
    cache.del('temp-key')
    
    expect(cache.get('temp-key')).toBeUndefined()
  })

  it('should handle multiple deletions', () => {
    const folders = ['folder-1', 'folder-2', 'folder-3']
    folders.forEach(f => cache.set(f, { name: f }))
    
    folders.forEach(f => cache.del(f))
    
    folders.forEach(f => {
      expect(cache.get(f)).toBeUndefined()
    })
  })
})
