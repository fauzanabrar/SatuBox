import { NextAuthOptions, JWT } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { DatabaseUser, getUserByUsername } from "@/lib/supabase/db/users";
import { compare } from "bcryptjs";
import { SessionType, UserSession } from "@/types/api/auth";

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
      async authorize(credentials): Promise<Partial<UserSession> | null> {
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
    async jwt({
      token,
      user,
    }: {
      token: JWT;
      user?: Partial<UserSession>;
    }): Promise<UserToken> {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.username = user.username;
      }
      return token as UserToken;
    },
    async session({
      session,
      token,
    }: {
      session: SessionType;
      token: UserToken;
    }): Promise<SessionType> {
      if (session.user) {
        session.user.id = token.id;
        session.user.role = token.role;
        session.user.username = token.username;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
    error: "/error",
    verifyRequest: "/verify-request",
    newUser: "/new-user",
  },
};
