/**
 * Turns passwords into storable hashes and checks them. The rest of the
 * application only talks to this contract, so the algorithm can change in one
 * place.
 */
export abstract class PasswordHasher {
  abstract hash(password: string): Promise<string>;

  /** False for a wrong password and for a malformed stored hash. */
  abstract verify(passwordHash: string, password: string): Promise<boolean>;
}
