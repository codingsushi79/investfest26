"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  Briefcase,
  ChevronDown,
  Coins,
  Factory,
  Handshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Newspaper,
  Rocket,
  ShieldCheck,
  CandlestickChart,
  User,
  Users,
} from "lucide-react";
import { MarketStatus } from "@/components/market/market-status";
import { TickerTape } from "@/components/market/ticker-tape";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { appConfig, authConfig, featuresConfig } from "@/lib/config";
import { money } from "@/lib/format";
import { useLive } from "@/lib/live";
import { useMarketFeed } from "@/lib/use-market";
import { cn } from "@/lib/utils";

type ShellUser = {
  id: string;
  username: string;
  name: string | null;
  balance: number;
} | null;

type NavLink = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  feature?: keyof typeof featuresConfig;
};

/** Always in the bar. */
const primaryLinks: NavLink[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/markets", label: "Markets", icon: CandlestickChart, feature: "trading" },
  { href: "/ipo", label: "IPOs", icon: Rocket, feature: "ipo" },
  { href: "/corp", label: "Corporate", icon: Factory, feature: "corporate" },
  { href: "/leaderboard", label: "Leaderboard", icon: BarChart3, feature: "leaderboard" },
];

/** Tucked under "More" on wide screens. */
const secondaryLinks: NavLink[] = [
  { href: "/offers", label: "Offers", icon: Handshake, feature: "offers" },
  { href: "/crypto", label: "Crypto", icon: Coins, feature: "crypto" },
  { href: "/firms", label: "Firms", icon: Briefcase, feature: "firms" },
  { href: "/news", label: "News", icon: Newspaper, feature: "news" },
  { href: "/portfolios", label: "Portfolios", icon: Users, feature: "portfolios" },
  { href: "/profile", label: "Profile", icon: User, feature: "userProfiles" },
];

const enabled = (link: NavLink) => !link.feature || featuresConfig[link.feature];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Logo() {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5">
      <span className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[oklch(0.62_0.16_250)] text-primary-foreground shadow-md shadow-primary/30">
        <CandlestickChart className="size-4" />
      </span>
      <span className="text-base font-bold tracking-tight">{appConfig.title}</span>
    </Link>
  );
}

/** The menu renders in a portal, outside any form, so sign out by hand. */
async function signOut() {
  await fetch("/api/auth/signout", { method: "POST", credentials: "include" }).catch(() => {});
  window.location.href = "/";
}

function SignOutForm({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <form action="/api/auth/signout" method="post" className={className}>
      {children}
    </form>
  );
}

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: ShellUser;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isOperator = user?.username === authConfig.operatorUsername;

  const { data: liveUser } = useLive<{ balance: number }>(user ? "/api/user" : null);
  const { data: feed } = useMarketFeed(!!user);
  const balance = liveUser?.balance ?? user?.balance ?? 0;

  const primary = primaryLinks.filter(enabled);
  const secondary = secondaryLinks.filter(enabled);
  const all = [...primary, ...secondary, ...(isOperator ? [{ href: "/admin", label: "Operator", icon: ShieldCheck }] : [])];
  const moreActive = secondary.some((l) => isActive(pathname, l.href));

  if (!user) {
    return (
      <div className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 bg-background/70 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
            <Logo />
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Link href="/signin" className={buttonVariants({ size: "sm" })}>
                Sign in
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-6">
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-40 bg-background/75 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="border-b">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
            <Logo />

            <nav className="hidden items-center gap-0.5 lg:flex">
              {primary.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                    isActive(pathname, link.href)
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {link.label}
                </Link>
              ))}
              {secondary.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className={cn(
                      "flex items-center gap-1 rounded-full px-3.5 py-1.5 text-sm font-medium outline-none transition-colors",
                      moreActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    More <ChevronDown className="size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-48">
                    {secondary.map((link) => {
                      const Icon = link.icon;
                      return (
                        <DropdownMenuItem key={link.href} render={<Link href={link.href} />}>
                          <Icon className="size-4" />
                          {link.label}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {isOperator && (
                <Link
                  href="/admin"
                  className={cn(
                    "ml-1 flex items-center gap-1.5 rounded-full border border-primary/30 px-3.5 py-1.5 text-sm font-medium transition-colors",
                    isActive(pathname, "/admin")
                      ? "bg-primary text-primary-foreground"
                      : "text-primary hover:bg-primary/10"
                  )}
                >
                  <ShieldCheck className="size-3.5" />
                  Operator
                </Link>
              )}
            </nav>

            <div className="ml-auto flex items-center gap-2">
              <MarketStatus open={feed?.open} className="hidden sm:inline-flex" />
              <div className="hidden flex-col items-end leading-none sm:flex">
                <span className="eyebrow text-[10px]">Cash</span>
                <span className="num text-sm font-medium">{money(balance)}</span>
              </div>
              <ThemeToggle />

              <DropdownMenu>
                <DropdownMenuTrigger
                  className="hidden size-8 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold uppercase text-primary outline-none ring-primary/40 focus-visible:ring-2 lg:flex"
                  aria-label="Account"
                >
                  {(user.name ?? user.username).charAt(0)}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel>
                    <div className="truncate font-medium text-foreground">{user.username}</div>
                    {isOperator && <div className="eyebrow text-primary">Operator</div>}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {featuresConfig.userProfiles && (
                    <DropdownMenuItem render={<Link href="/profile" />}>
                      <User className="size-4" /> Profile
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={signOut}>
                    <LogOut className="size-4" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Sheet open={open} onOpenChange={setOpen}>
                <SheetTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Open menu" className="lg:hidden" />}>
                  <Menu className="size-5" />
                </SheetTrigger>
                <SheetContent side="right" className="w-72 p-0">
                  <SheetHeader className="border-b p-4">
                    <SheetTitle className="flex items-center justify-between">
                      <span>{user.username}</span>
                      <span className="num text-sm font-normal text-muted-foreground">{money(balance)}</span>
                    </SheetTitle>
                    <MarketStatus open={feed?.open} className="w-fit" />
                  </SheetHeader>
                  <nav className="flex flex-col gap-0.5 p-3">
                    {all.map((link) => {
                      const Icon = link.icon;
                      return (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setOpen(false)}
                          className={cn(
                            "flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium",
                            isActive(pathname, link.href)
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          <Icon className="size-4" />
                          {link.label}
                        </Link>
                      );
                    })}
                  </nav>
                  <SignOutForm className="border-t p-3">
                    <Button type="submit" variant="outline" size="sm" className="w-full">
                      <LogOut data-icon="inline-start" /> Sign out
                    </Button>
                  </SignOutForm>
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </div>
        {featuresConfig.trading && <TickerTape />}
      </header>

      <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-8 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  );
}
