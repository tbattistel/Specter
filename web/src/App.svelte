<script lang="ts">
  // Placeholder shell. Task 4 (s-ui-start) adds the Plans, Start and Plan pages.
  let health = $state<'checking' | 'ok' | 'offline'>('checking');

  $effect(() => {
    fetch('/api/health')
      .then((r) => (health = r.ok ? 'ok' : 'offline'))
      .catch(() => (health = 'offline'));
  });
</script>

<main>
  <h1>Specter</h1>
  <p>Server: <span class="status {health}">{health}</span></p>
</main>

<style>
  main {
    max-width: 960px;
    margin: 0 auto;
    padding: 2rem 1rem;
  }
  .status.ok {
    color: var(--ok);
  }
  .status.offline {
    color: var(--danger);
  }
</style>
