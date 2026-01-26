import { NextAuthOptions, type User, type Session } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { DatabaseUser, getUserByUsername } from "@/lib/supabase/db/users";
import { compare } from "bcryptjs";
import { SessionType, UserSession } from "@/types/api/auth";
import type { JWT } from "next-auth/jwt";

interface UserToken extends JWT {
  id: string;
  name: string;
  username: string;
  role: string;
}

interface CredentialsInput {
  username?: string;
  password?: string;
}

interface AuthorizedUser extends User {
  id: string;
  name: string;
  username: string;
  role: string;
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        username: { label: "username", type: "text", placeholder: "username" },
        password: {
          label: "Password",
          type: "password",
          placeholder: "password",
        },
      },
      async authorize(credentials): Promise<AuthorizedUser | null> {
        // check credentials to db
        try {
          if (!credentials?.username || !credentials?.password) {
            return null;
          }

          const user: DatabaseUser | null = await getUserByUsername(
            credentials.username,
          );
          if (!user) {
            return null;
          }
          const comparedPassword = await compare(
            credentials.password,
            user.password,
          );
          if (comparedPassword) {
            return {
              id: user.username,
              name: user.name,
              username: user.username,
              role: user.role,
            };
          }
          return null;
        } catch (e) {
          return null;
        }
      },
    }),
  ],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt(params: {
      token: JWT;
      user?: User | any;
      account?: any;
      profile?: any;
      trigger?: string;
      isNewUser?: boolean;
      session?: any;
    }): Promise<JWT> {
      const { token, user } = params;
      if (user) {
        token.id = (user as AuthorizedUser).id;
        token.role = (user as AuthorizedUser).role;
        token.username = (user as AuthorizedUser).username;
      }
      return token;
    },
    async session(params: {
      session: Session;
      token: JWT;
      user?: User | any;
      newSession?: any;
      trigger?: string;
    }): Promise<SessionType> {
      const { session, token } = params;
      // NextAuth provides session.user as optional, but our SessionType requires it
      // So we cast and populate it with token data
      const customSession = session as SessionType;
      if (customSession.user) {
        customSession.user.id = (token as any).id;
        customSession.user.role = (token as any).role;
        customSession.user.username = (token as any).username;
      }
      return customSession;
    },
  },
  pages: {
    signIn: "/login",
    error: "/error",
    verifyRequest: "/verify-request",
    newUser: "/new-user",
  },
};
