export class ProjectOwnerError extends Error {
  constructor(
    public readonly code:
      | "VEXT_OWNER_BUSY"
      | "VEXT_OWNER_UNVERIFIED"
      | "VEXT_OWNER_CLOSED",
    message: string,
  ) {
    super(`[vextjs] ${code}: ${message}`);
    this.name = "ProjectOwnerError";
  }
}
