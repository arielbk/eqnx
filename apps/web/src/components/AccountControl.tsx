import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { AccountMenu } from "./AccountMenu.tsx";
import { CloudAccountMenu } from "./CloudAccountMenu.tsx";

/** The account this board shows: a cloud one, or the one this machine syncs with. */
export function AccountControl({ variant }: { variant?: "default" | "bare" }) {
  const { capabilities, remote } = useTraceDataSource();
  if (remote) return <CloudAccountMenu variant={variant} />;
  return capabilities.account ? <AccountMenu variant={variant} /> : null;
}
