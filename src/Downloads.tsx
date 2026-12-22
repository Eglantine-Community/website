import { useEffect, useState, type ReactNode } from "react";
import { FaAndroid, FaApple, FaLinux, FaWindows } from "react-icons/fa";
import { SiNixos } from "react-icons/si";
import { DOCS_URL, REPO, REPO_URL } from "./config";

type Asset = { name: string; browser_download_url: string; size: number };
type Release = {
  id: number;
  name: string;
  tag_name: string;
  prerelease: boolean;
  published_at: string;
  html_url: string;
  assets: Asset[];
};

type Channel = "stable" | "rc" | "daily" | "branch";
type Platform = "windows" | "linux" | "macos" | "android";
type SelectorPlatform = Platform | "nixos";
type Arch = "x86_64" | "aarch64" | "arm64";
type Variant = "standard" | "pgo";

type Build = {
  platform: Platform;
  arch: Arch;
  variant: Variant;
  format: string;
  asset: Asset;
};

const CHANNELS: { id: Channel; label: string; hint: string }[] = [
  {
    id: "stable",
    label: "Stable",
    hint: "Tagged versions, e.g. v1.2.0. Safest choice.",
  },
  {
    id: "rc",
    label: "Release candidate",
    hint: "Next stable version, still being tested.",
  },
  {
    id: "daily",
    label: "Daily",
    hint: "Built every day from the main branch.",
  },
  {
    id: "branch",
    label: "Branch builds",
    hint: "Test builds of open pull requests.",
  },
];

const PLATFORM_META: Record<Platform, { label: string; icon: ReactNode }> = {
  windows: { label: "Windows", icon: <FaWindows aria-hidden="true" /> },
  linux: { label: "Linux", icon: <FaLinux aria-hidden="true" /> },
  macos: { label: "macOS", icon: <FaApple aria-hidden="true" /> },
  android: { label: "Android", icon: <FaAndroid aria-hidden="true" /> },
};
const PLATFORM_ORDER: Platform[] = ["windows", "linux", "macos", "android"];

const ARCH_LABEL: Record<Arch, string> = {
  x86_64: "x86_64",
  aarch64: "aarch64",
  arm64: "arm64",
};
const ARCH_ORDER: Arch[] = ["x86_64", "aarch64", "arm64"];

const VARIANT_LABEL: Record<Variant, string> = {
  standard: "Standard",
  pgo: "PGO (optimised)",
};
const VARIANT_ORDER: Variant[] = ["pgo", "standard"];

const FORMAT_ORDER = ["dmg", "AppImage", "zip", "tar.gz", "APK"];

// Nix builds are published through the project's flake (and Cachix), not as
// GitHub release files.
const NIX_FLAKE = "github:Eglantine-Community/Eglantine";
const NIX_ARCH = "x86_64 / aarch64";

// Matches both the legacy "eglantine-linux-x86_64-pgo.AppImage" names and
// the versioned "eglantine_v1.1.0_linux-x86_64.AppImage" /
// "eglantine_daily-20261222_windows-x86_64.zip" names.
const BUILD_RE =
  /(?:^|[_-])(windows|linux|macos|android)-(x86_64|aarch64|arm64)(?:-(pgo))?\.(AppImage|tar\.gz|zip|dmg|apk)$/i;

function parseBuild(asset: Asset): Build | null {
  const m = BUILD_RE.exec(asset.name);
  if (!m) return null;
  const ext = m[4].toLowerCase();
  return {
    platform: m[1].toLowerCase() as Platform,
    arch: m[2].toLowerCase() as Arch,
    variant: m[3] ? "pgo" : "standard",
    format:
      ext === "tar.gz"
        ? "tar.gz"
        : ext === "appimage"
          ? "AppImage"
          : ext === "apk"
            ? "APK"
            : ext,
    asset,
  };
}

function sortedUnique<T>(values: T[], order: readonly T[]): T[] {
  return [...new Set(values)].sort(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  );
}

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  if (/Mac/i.test(ua) && !/iPhone|iPad/i.test(ua)) return "macos";
  if (/Linux|X11/i.test(ua)) return "linux";
  return "windows";
}

function classify(r: Release): Channel {
  if (!r.prerelease) return "stable";
  if (/-rc\d*/i.test(r.tag_name)) return "rc";
  if (/build\s+\d{2}\/\d{2}\/\d{4}/i.test(r.name)) return "daily";
  return "branch";
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(0)} MB`;
const fmtDate = (s: string) =>
  new Date(s).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function SelectorColumn({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="bg-panel p-4 sm:p-5">
      <p className="text-xs font-bold uppercase tracking-widest text-panel-fg/60">
        {label}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Choice({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
        selected
          ? "bg-rose text-white"
          : "bg-panel-fg/10 text-panel-fg hover:bg-panel-fg/15"
      }`}
    >
      {children}
    </button>
  );
}

export default function Downloads() {
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState(false);
  const [channel, setChannel] = useState<Channel>("daily");
  const [platform, setPlatform] = useState<SelectorPlatform>(detectPlatform);
  const [arch, setArch] = useState<Arch>("x86_64");
  const [variant, setVariant] = useState<Variant>("pgo");
  const [format, setFormat] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`https://api.github.com/repos/${REPO}/releases?per_page=60`, {
      signal: ctrl.signal,
    })
      .then((r) =>
        r.ok ? (r.json() as Promise<Release[]>) : Promise.reject(r.status),
      )
      .then(setReleases)
      .catch((e) => {
        if (e?.name !== "AbortError") setError(true);
      });
    return () => ctrl.abort();
  }, []);

  const inChannel = releases?.filter((r) => classify(r) === channel) ?? [];
  const latest = inChannel[0];
  const older = inChannel.slice(1, channel === "branch" ? 8 : 4);

  const builds = (latest?.assets ?? [])
    .map(parseBuild)
    .filter((b): b is Build => b !== null);

  const rank = (b: Build) => [
    PLATFORM_ORDER.indexOf(b.platform),
    ARCH_ORDER.indexOf(b.arch),
    VARIANT_ORDER.indexOf(b.variant),
    FORMAT_ORDER.indexOf(b.format),
  ];
  const allBuilds = [...builds].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return ra[i] - rb[i];
    }
    return a.asset.name.localeCompare(b.asset.name);
  });

  const isNix = platform === "nixos";
  const platformOptions = PLATFORM_ORDER.filter((p) =>
    builds.some((b) => b.platform === p),
  );
  const activePlatform = platformOptions.includes(platform as Platform)
    ? (platform as Platform)
    : (platformOptions[0] ?? "linux");
  const platformBuilds = builds.filter((b) => b.platform === activePlatform);

  const archOptions = sortedUnique(
    platformBuilds.map((b) => b.arch),
    ARCH_ORDER,
  );
  const activeArch = archOptions.includes(arch) ? arch : archOptions[0];
  const archBuilds = platformBuilds.filter((b) => b.arch === activeArch);

  const variantOptions = sortedUnique(
    archBuilds.map((b) => b.variant),
    VARIANT_ORDER,
  );
  const activeVariant = variantOptions.includes(variant)
    ? variant
    : variantOptions[0];
  const variantBuilds = archBuilds.filter((b) => b.variant === activeVariant);

  const formatOptions = sortedUnique(
    variantBuilds.map((b) => b.format),
    FORMAT_ORDER,
  );
  const activeFormat = formatOptions.includes(format) ? format : formatOptions[0];
  const selectedBuild = variantBuilds.find((b) => b.format === activeFormat);
  const nixCommand = `nix run ${NIX_FLAKE}#${
    variant === "pgo" ? "eglantine-pgo" : "eglantine"
  }`;

  return (
    <section id="download" className="bg-panel text-panel-fg">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:py-24">
        <h2 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
          Download Eglantine
        </h2>
        <p className="mt-4 max-w-[60ch] leading-relaxed text-panel-fg/80">
          Choose your platform, architecture and build type. The list is read
          from the latest release, so it always shows the files that actually
          exist. New here? Read the{" "}
          <a
            href={DOCS_URL}
            className="font-semibold underline underline-offset-4 hover:text-rose"
          >
            documentation
          </a>{" "}
          for setup, keys and troubleshooting.
        </p>

        <div
          role="tablist"
          aria-label="Release channel"
          className="mt-8 flex flex-wrap gap-x-4 gap-y-2 border-b border-panel-fg/15 sm:gap-x-6"
        >
          {CHANNELS.map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={channel === c.id}
              onClick={() => setChannel(c.id)}
              className={`-mb-px border-b-2 pb-3 text-sm font-semibold ${channel === c.id ? "border-rose text-rose" : "border-transparent text-panel-fg/70 hover:text-panel-fg"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <p className="mt-4 text-panel-fg/70">
          {CHANNELS.find((c) => c.id === channel)!.hint}
        </p>

        <div className="mt-10 min-h-40" aria-live="polite">
          {error && (
            <p>
              Couldn't load releases from GitHub.
              <a className="underline" href={`${REPO_URL}/releases`}>
                Open the releases page
              </a>
              instead.
            </p>
          )}
          {!error && !releases && (
            <p className="text-panel-fg/70">Loading releases…</p>
          )}
          {releases && !latest && (
            <p>
              No {CHANNELS.find((c) => c.id === channel)!.label.toLowerCase()}
              build yet. Try another channel.
            </p>
          )}

          {latest && builds.length === 0 && (
            <p>
              This release has no recognised build files.{" "}
              <a className="underline" href={latest.html_url}>
                See all files on GitHub
              </a>
              .
            </p>
          )}

          {latest && builds.length > 0 && (
            <>
              <div className="grid gap-px overflow-hidden rounded-2xl border border-panel-fg/15 bg-panel-fg/15 sm:grid-cols-2 lg:grid-cols-4">
                <SelectorColumn label="Platform">
                  {platformOptions.map((p) => (
                    <Choice
                      key={p}
                      selected={!isNix && activePlatform === p}
                      onClick={() => setPlatform(p)}
                    >
                      {PLATFORM_META[p].icon}
                      {PLATFORM_META[p].label}
                    </Choice>
                  ))}
                  <Choice
                    selected={isNix}
                    onClick={() => setPlatform("nixos")}
                  >
                    <SiNixos aria-hidden="true" />
                    NixOS
                  </Choice>
                </SelectorColumn>

                {isNix ? (
                  <>
                    <SelectorColumn label="Architecture">
                      <span className="inline-flex items-center rounded-lg bg-panel-fg/10 px-3 py-2 text-sm font-semibold">
                        {NIX_ARCH}
                      </span>
                    </SelectorColumn>

                    <SelectorColumn label="Build">
                      {VARIANT_ORDER.map((v) => (
                        <Choice
                          key={v}
                          selected={variant === v}
                          onClick={() => setVariant(v)}
                        >
                          {VARIANT_LABEL[v]}
                        </Choice>
                      ))}
                    </SelectorColumn>

                    <SelectorColumn label="Package">
                      <span className="inline-flex items-center rounded-lg bg-rose px-3 py-2 text-sm font-semibold text-white">
                        flake
                      </span>
                    </SelectorColumn>
                  </>
                ) : (
                  <>
                    <SelectorColumn label="Architecture">
                      {archOptions.map((a) => (
                        <Choice
                          key={a}
                          selected={activeArch === a}
                          onClick={() => setArch(a)}
                        >
                          {ARCH_LABEL[a]}
                        </Choice>
                      ))}
                    </SelectorColumn>

                    <SelectorColumn label="Build">
                      {variantOptions.map((v) => (
                        <Choice
                          key={v}
                          selected={activeVariant === v}
                          onClick={() => setVariant(v)}
                        >
                          {VARIANT_LABEL[v]}
                        </Choice>
                      ))}
                    </SelectorColumn>

                    <SelectorColumn label="Package">
                      {formatOptions.map((f) => (
                        <Choice
                          key={f}
                          selected={activeFormat === f}
                          onClick={() => setFormat(f)}
                        >
                          {f}
                        </Choice>
                      ))}
                    </SelectorColumn>
                  </>
                )}
              </div>

              <p className="mt-3 text-sm text-panel-fg/60">
                {isNix
                  ? "Nix picks the architecture that matches your machine. These builds come from the flake, not from GitHub releases."
                  : `PGO builds are profile-guided optimised — a little faster, but less tested. Only the combinations present in the latest ${CHANNELS.find((c) => c.id === channel)!.label.toLowerCase()} release are shown.`}
              </p>

              {isNix ? (
                <div className="mt-8 rounded-2xl border border-panel-fg/15 bg-panel-fg/5 p-5 sm:p-6">
                  <p className="font-display text-2xl font-semibold">
                    NixOS / Nix
                  </p>
                  <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-panel-fg/70">
                    Nix builds aren't attached to GitHub releases — they come
                    from the project flake, which tracks the latest commit.
                  </p>
                  <code className="mt-4 block overflow-x-auto rounded-lg bg-page px-4 py-3 font-mono text-sm whitespace-nowrap text-fg">
                    {nixCommand}
                  </code>
                  <p className="mt-3 text-sm text-panel-fg/70">
                    Works on NixOS and macOS through nix-darwin. See the{" "}
                    <a
                      href={`${REPO_URL}/blob/nx2/flake.nix`}
                      className="font-semibold text-rose underline underline-offset-4"
                    >
                      flake
                    </a>{" "}
                    for every output.
                  </p>
                </div>
              ) : (
                <>
                <div className="mt-8 grid gap-6 rounded-2xl border border-panel-fg/15 p-5 sm:p-6 lg:grid-cols-[1fr_auto] lg:items-center">
                <div>
                  <p className="font-display text-2xl font-semibold">
                    {latest.name || latest.tag_name}
                  </p>
                  <p className="mt-1 text-sm text-panel-fg/70">
                    Published {fmtDate(latest.published_at)} ·{" "}
                    <a className="underline" href={latest.html_url}>
                      Release notes
                    </a>
                  </p>
                  {selectedBuild && (
                    <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        {PLATFORM_META[selectedBuild.platform].icon}
                        {PLATFORM_META[selectedBuild.platform].label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ARCH_LABEL[selectedBuild.arch]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{VARIANT_LABEL[selectedBuild.variant]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedBuild.format}</span>
                    </p>
                  )}
                </div>
                {selectedBuild ? (
                  <a
                    href={selectedBuild.asset.browser_download_url}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-fg px-8 py-4 font-semibold text-page transition-all duration-200 hover:-translate-y-0.5 hover:bg-rose hover:text-white sm:w-auto"
                  >
                    {PLATFORM_META[selectedBuild.platform].icon}
                    Download {selectedBuild.format} (
                    {mb(selectedBuild.asset.size)})
                  </a>
                ) : (
                  <a
                    href={latest.html_url}
                    className="inline-flex w-full items-center justify-center rounded-full border border-panel-fg/40 px-8 py-4 text-center font-semibold hover:bg-panel-fg/10 sm:w-auto"
                  >
                    No matching file — see all files
                  </a>
                )}
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  aria-expanded={showAll}
                  onClick={() => setShowAll((v) => !v)}
                  className="text-sm font-semibold text-rose underline-offset-4 hover:underline"
                >
                  {showAll
                    ? "Hide available builds"
                    : `See all ${builds.length} builds in this release`}
                </button>
              </div>

              {showAll && (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
                    <thead className="text-panel-fg/60">
                      <tr className="border-b border-panel-fg/15">
                        <th className="py-2 pr-4 font-semibold">Platform</th>
                        <th className="py-2 pr-4 font-semibold">Architecture</th>
                        <th className="py-2 pr-4 font-semibold">Build</th>
                        <th className="py-2 pr-4 font-semibold">Package</th>
                        <th className="py-2 text-right font-semibold">Size</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-panel-fg/10">
                      {allBuilds.map((b) => (
                        <tr key={b.asset.name}>
                          <td className="py-2 pr-4 whitespace-nowrap">
                            {PLATFORM_META[b.platform].label}
                          </td>
                          <td className="py-2 pr-4">{ARCH_LABEL[b.arch]}</td>
                          <td className="py-2 pr-4">{VARIANT_LABEL[b.variant]}</td>
                          <td className="py-2 pr-4">
                            <a
                              href={b.asset.browser_download_url}
                              title={b.asset.name}
                              className="font-semibold underline-offset-4 hover:underline"
                            >
                              {b.format}
                            </a>
                          </td>
                          <td className="py-2 text-right text-panel-fg/60">
                            {mb(b.asset.size)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
                </>
              )}
            </>
          )}

          {!isNix && older.length > 0 && (
            <ul className="mt-10 divide-y divide-panel-fg/10 border-t border-panel-fg/10 text-sm">
              {older.map((r) => (
                <li key={r.id} className="flex justify-between gap-4 py-3">
                  <a className="hover:underline" href={r.html_url}>
                    {r.name || r.tag_name}
                  </a>
                  <span className="shrink-0 text-panel-fg/60">
                    {fmtDate(r.published_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
