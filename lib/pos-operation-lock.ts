export type OperationMode = "new" | "retry";

export class OperationLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OperationLockError";
  }
}

export function requireNewOperationLock(locks: LockManager | undefined, serverProtected=false): void {
  if ((!locks || typeof locks.request !== "function") && !serverProtected) {
    throw new OperationLockError(
      "Este navegador no permite proteger operaciones simultáneas. Usa un navegador actualizado antes de registrar o cobrar una operación nueva.",
    );
  }
}

/**
 * Serialize work across tabs using the existing pending-operation storage key.
 * Never queue a second click: after the first operation clears its pending
 * record, queued work could otherwise create another operation with a new UUID.
 * An unlocked retry is permitted only for an existing, server-idempotent UUID;
 * callers must verify that exact UUID after reading storage and never create one.
 */
export async function runProtectedOperation(
  locks: LockManager | undefined,
  key: string,
  mode: OperationMode,
  run: () => Promise<void>,
  serverProtected = false,
): Promise<void> {
  if (!locks || typeof locks.request !== "function") {
    if (mode === "retry" || serverProtected) {
      await run();
      return;
    }
    requireNewOperationLock(locks);
    return;
  }

  await locks.request(key, { mode: "exclusive", ifAvailable: true }, async (lock) => {
    if (!lock) {
      throw new OperationLockError(
        "Otra pestaña está procesando una operación. Verifica su resultado antes de volver a registrar o cobrar.",
      );
    }
    await run();
  });
}
