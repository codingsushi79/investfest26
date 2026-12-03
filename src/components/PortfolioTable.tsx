import Link from "next/link";
import { PieChart } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Delta } from "@/components/market/figures";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { count, money } from "@/lib/format";

type HoldingRow = {
  symbol: string;
  name: string;
  shares: number;
  latestPrice: number;
  value: number;
  avgCost?: number | null;
  gain?: number | null;
};

type CryptoRow = {
  cryptoId: string;
  symbol: string;
  units: number;
  price: number;
  value: number;
};

type FirmStakeRow = {
  firmId: string;
  name: string;
  slug: string;
  units: number;
  value: number;
  isManager: boolean;
};

type IpoRow = { symbol: string; name: string; shares: number; amount: number };

/** Coin amounts are fractional; trim the noise without hiding small bags. */
function formatUnits(units: number) {
  return units >= 1
    ? units.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : units.toFixed(4);
}

/**
 * Everything the user owns: shares, IPO commitments, coins and stakes in
 * firms. They are all holdings, so they belong in one table.
 */
export function PortfolioTable({
  rows,
  crypto = [],
  firmStakes = [],
  ipo = [],
}: {
  rows: HoldingRow[];
  crypto?: CryptoRow[];
  firmStakes?: FirmStakeRow[];
  ipo?: IpoRow[];
}) {
  if (rows.length === 0 && crypto.length === 0 && firmStakes.length === 0 && ipo.length === 0) {
    return (
      <EmptyState
        icon={PieChart}
        title="No positions yet"
        description="Buy shares on the market or subscribe to an IPO to get started."
        action={{ href: "/markets", label: "Browse the market" }}
      />
    );
  }

  const showCost = rows.some((r) => r.avgCost != null);

  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="eyebrow">Holding</TableHead>
            <TableHead className="eyebrow text-right">Qty</TableHead>
            <TableHead className="eyebrow text-right">Price</TableHead>
            {showCost && <TableHead className="eyebrow hidden text-right md:table-cell">Avg cost</TableHead>}
            <TableHead className="eyebrow text-right">Value</TableHead>
            {showCost && <TableHead className="eyebrow hidden text-right sm:table-cell">P&amp;L</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={`stock-${row.symbol}`}>
              <TableCell>
                <Link href={`/markets/${row.symbol}`} className="group flex flex-col">
                  <span className="num font-semibold group-hover:text-primary">{row.symbol}</span>
                  <span className="max-w-48 truncate text-xs text-muted-foreground">{row.name}</span>
                </Link>
              </TableCell>
              <TableCell className="num text-right">{count(row.shares)}</TableCell>
              <TableCell className="num text-right">{money(row.latestPrice)}</TableCell>
              {showCost && (
                <TableCell className="num hidden text-right text-muted-foreground md:table-cell">
                  {row.avgCost != null ? money(row.avgCost) : "—"}
                </TableCell>
              )}
              <TableCell className="num text-right font-medium">{money(row.value)}</TableCell>
              {showCost && (
                <TableCell className="hidden text-right sm:table-cell">
                  {row.gain != null ? <Delta value={row.gain} /> : "—"}
                </TableCell>
              )}
            </TableRow>
          ))}

          {ipo.map((row) => (
            <TableRow key={`ipo-${row.symbol}`}>
              <TableCell>
                <Link href="/ipo" className="group flex flex-col">
                  <span className="flex items-center gap-2">
                    <span className="num font-semibold group-hover:text-ipo">{row.symbol}</span>
                    <Badge variant="outline" className="border-ipo/40 text-ipo">IPO</Badge>
                  </span>
                  <span className="max-w-48 truncate text-xs text-muted-foreground">{row.name}</span>
                </Link>
              </TableCell>
              <TableCell className="num text-right">{count(row.shares)}</TableCell>
              <TableCell className="num text-right">{money(row.amount / row.shares)}</TableCell>
              {showCost && <TableCell className="hidden md:table-cell" />}
              <TableCell className="num text-right font-medium">{money(row.amount)}</TableCell>
              {showCost && (
                <TableCell className="hidden text-right text-xs text-muted-foreground sm:table-cell">
                  in escrow
                </TableCell>
              )}
            </TableRow>
          ))}

          {crypto.map((coin) => (
            <TableRow key={`crypto-${coin.cryptoId}`}>
              <TableCell>
                <span className="flex items-center gap-2">
                  <span className="num font-semibold">${coin.symbol}</span>
                  <Badge variant="outline">crypto</Badge>
                </span>
              </TableCell>
              <TableCell className="num text-right">{formatUnits(coin.units)}</TableCell>
              <TableCell className="num text-right">{money(coin.price)}</TableCell>
              {showCost && <TableCell className="hidden md:table-cell" />}
              <TableCell className="num text-right font-medium">{money(coin.value)}</TableCell>
              {showCost && <TableCell className="hidden sm:table-cell" />}
            </TableRow>
          ))}

          {firmStakes.map((stake) => (
            <TableRow key={`firm-${stake.firmId}`}>
              <TableCell>
                <span className="flex items-center gap-2">
                  <Link href={`/firms/${stake.slug}`} className="font-medium hover:underline">
                    {stake.name}
                  </Link>
                  <Badge variant="outline">{stake.isManager ? "your firm" : "firm"}</Badge>
                </span>
              </TableCell>
              <TableCell className="num text-right">{formatUnits(stake.units)}</TableCell>
              <TableCell className="text-right text-muted-foreground">—</TableCell>
              {showCost && <TableCell className="hidden md:table-cell" />}
              <TableCell className="num text-right font-medium">{money(stake.value)}</TableCell>
              {showCost && <TableCell className="hidden sm:table-cell" />}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
