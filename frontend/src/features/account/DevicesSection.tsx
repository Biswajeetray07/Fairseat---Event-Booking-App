import { DesktopIcon, DeviceMobileIcon } from "@phosphor-icons/react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { errorMessage } from "../../lib/api-errors";
import { formatDateTime } from "../../lib/format";
import { useDevices, useSignOutDevice } from "./account.hooks";
import type { Device } from "./account.types";
import { AccountSection } from "./AccountSection";

interface DeviceRowProps {
  device: Device;
  isSigningOut: boolean;
  isDisabled: boolean;
  onSignOut: () => void;
}

function DeviceRow({ device, isSigningOut, isDisabled, onSignOut }: DeviceRowProps) {
  const DeviceIcon = device.type === "MOBILE" ? DeviceMobileIcon : DesktopIcon;

  return (
    <li className="flex items-center gap-3 rounded-2xl border border-line p-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-ink-secondary">
        <DeviceIcon size={20} aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="title-4">{device.name}</p>
        <p className="caption-2 break-words text-ink-secondary">
          {device.isCurrent ? "Active now" : `Last active ${formatDateTime(device.lastActiveAt)}`}
          {device.ipAddress && (
            <span className="block text-ink-tertiary">IP address {device.ipAddress}</span>
          )}
        </p>
      </div>
      {device.isCurrent ? (
        <Badge tone="success">This device</Badge>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Sign out ${device.name}`}
          disabled={isDisabled}
          onClick={onSignOut}
        >
          {isSigningOut ? "Signing out" : "Sign out"}
        </Button>
      )}
    </li>
  );
}

/** Where the person is signed in. They can end a sign in they do not recognize. */
export function DevicesSection() {
  const devices = useDevices();
  const signOut = useSignOutDevice();
  const pendingDevice = signOut.isPending ? signOut.variables : null;
  const others = devices.data?.filter((device) => !device.isCurrent) ?? [];

  return (
    <AccountSection
      title="Where you are signed in"
      description="If you do not recognize a device, sign it out and change your password."
    >
      {signOut.isError && <FormMessage tone="error">{errorMessage(signOut.error)}</FormMessage>}

      {devices.data ? (
        <ul className="flex flex-col gap-2">
          {devices.data.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              isSigningOut={pendingDevice === device.id}
              isDisabled={signOut.isPending}
              onSignOut={() => signOut.mutate(device.id)}
            />
          ))}
        </ul>
      ) : devices.isError ? (
        <>
          <FormMessage tone="error">{errorMessage(devices.error)}</FormMessage>
          <Button variant="secondary" className="self-start" onClick={() => void devices.refetch()}>
            Try again
          </Button>
        </>
      ) : (
        <div role="status" aria-label="Loading your devices" className="flex flex-col gap-2">
          <Skeleton className="h-16 rounded-2xl" />
          <Skeleton className="h-16 rounded-2xl" />
        </div>
      )}

      {others.length > 1 && (
        <Button
          variant="secondary"
          className="self-start"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate("others")}
        >
          {pendingDevice === "others" ? "Signing out" : "Sign out all other devices"}
        </Button>
      )}
    </AccountSection>
  );
}
