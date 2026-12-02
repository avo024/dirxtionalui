import { Amplify } from "aws-amplify";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import { sessionStorage } from "aws-amplify/utils";

// HIPAA automatic logoff on shared clinic PCs: keep Cognito tokens in
// sessionStorage (per tab, cleared when the tab/browser closes) instead of
// Amplify's default localStorage. Must run BEFORE Amplify.configure(), because
// configure() starts the OAuth listener that persists tokens after the Hosted
// UI redirect.
//
// Amplify v6 still keeps the OAuth in-flight data (state, PKCE verifier,
// "signed in via OAuth" flag) in localStorage regardless of this setting
// (DefaultOAuthStore is hard-wired to defaultStorage). That is fine: it holds
// no tokens, is removed as soon as the code exchange completes, and the redirect
// round-trip stays in the same tab so the tokens land in this tab's sessionStorage.
cognitoUserPoolsTokenProvider.setKeyValueStorage(sessionStorage);

const region = import.meta.env.VITE_COGNITO_REGION as string;
const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID as string;
const userPoolClientId = import.meta.env.VITE_COGNITO_APP_CLIENT_ID as string;
const cognitoDomain = import.meta.env.VITE_COGNITO_DOMAIN as string;

// Compute redirect URLs from the current origin so prod, dev, and Lovable
// preview environments all work without code changes. The Cognito App
// Client must list each origin's /callback and / URLs as allowed callback
// and sign-out URLs.
const origin =
  typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId,
      userPoolClientId,
      loginWith: {
        oauth: {
          domain: cognitoDomain,
          scopes: ["openid", "email", "profile", "aws.cognito.signin.user.admin"],
          redirectSignIn: [`${origin}/callback`],
          redirectSignOut: [`${origin}/`],
          responseType: "code",
        },
      },
    },
  },
});

export const cognitoConfig = {
  region,
  userPoolId,
  userPoolClientId,
  cognitoDomain,
};
