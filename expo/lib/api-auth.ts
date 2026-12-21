// lovable-skill: expo-backend-api@9. The default token getter; the project's auth skill replaces this file.

export function getAccessToken(): Promise<string | null> {
  return Promise.resolve(null);
}
