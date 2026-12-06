<script lang="ts">
  import { token } from './lib/api.js';
  import { live } from './lib/live.svelte.js';
  import { href, linkClick, router } from './lib/router.svelte.js';
  import PlansPage from './pages/PlansPage.svelte';
  import PlanPage from './pages/PlanPage.svelte';
  import StartPage from './pages/StartPage.svelte';
</script>

<header class="top">
  <a class="brand" href={href('/')} onclick={linkClick}>
    <span class="logo" aria-hidden="true">◐</span> Specter
  </a>
  <span
    class="conn"
    class:on={live.connected}
    title={live.connected ? 'Live: updates appear as files change' : 'Reconnecting to the server…'}
  >
    {live.connected ? 'Live' : 'Offline'}
  </span>
</header>

<main class:wide={router.route.page === 'plan' || router.route.page === 'start'}>
  {#if !token}
    <div class="error-box">
      This link has no access token. Run <code>specter open</code> in your terminal or agent to get a
      working link.
    </div>
  {:else if router.route.page === 'plans'}
    <PlansPage />
  {:else if router.route.page === 'start'}
    {#key router.route.draftId}
      <StartPage draftId={router.route.draftId} />
    {/key}
  {:else if router.route.page === 'plan'}
    {#key router.route.slug}
      <PlanPage slug={router.route.slug} />
    {/key}
  {:else}
    <h1>Page not found</h1>
    <p><a href={href('/')} onclick={linkClick}>Back to the plans</a></p>
  {/if}
</main>

<style>
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }
  .brand {
    color: var(--fg);
    font-weight: 700;
    font-size: 1.05rem;
    text-decoration: none;
  }
  .logo {
    color: var(--accent);
  }
  .conn {
    font-size: 0.8rem;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }
  .conn::before {
    content: '';
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--muted);
  }
  .conn.on::before {
    background: var(--ok);
  }
  main {
    max-width: 980px;
    margin: 0 auto;
    padding: 1.25rem 1.25rem 2rem;
  }
  main.wide {
    max-width: 1220px;
  }
  @media (max-width: 480px) {
    main {
      padding: 1rem 0.75rem 2rem;
    }
    .top {
      padding: 0.6rem 0.75rem;
    }
  }
</style>
