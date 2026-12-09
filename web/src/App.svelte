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
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.8rem 1.25rem 1.1rem;
    background: var(--surface);
    border-bottom: var(--line) solid var(--border);
  }
  /* Two thin accent stripes, like the lines above a handheld's screen. */
  .top::after {
    content: '';
    position: absolute;
    left: 1.25rem;
    right: 1.25rem;
    bottom: 5px;
    height: 7px;
    background: linear-gradient(var(--accent) 0 2px, transparent 2px 5px, var(--navy) 5px 7px);
  }
  .brand {
    color: var(--fg);
    font-family: var(--font-mono);
    font-style: italic;
    font-weight: 800;
    font-size: 1.15rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-decoration: none;
  }
  .brand:hover {
    text-decoration: none;
  }
  .logo {
    color: var(--accent);
    font-style: normal;
  }
  .conn {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
  }
  /* A power LED: lit while the live connection is up. */
  .conn::before {
    content: '';
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
    background: #6d6d72;
    border: 1px solid var(--border);
  }
  .conn.on::before {
    background: #e3262f;
    box-shadow: 0 0 6px 1px #ff4b52;
  }
  main {
    max-width: 980px;
    margin: 0 auto;
    padding: 1.5rem 1.25rem 2.5rem;
  }
  main.wide {
    max-width: 1220px;
  }
  @media (max-width: 480px) {
    main {
      padding: 1rem 0.75rem 2rem;
    }
    .top {
      padding: 0.6rem 0.75rem 1rem;
    }
    .top::after {
      left: 0.75rem;
      right: 0.75rem;
    }
  }
</style>
