// What an action's result has become when the phone app gets it. Types only.

/** Left out of JSON. */
type Unsent = undefined | symbol | ((...args: never[]) => unknown);

type Key<K, Value, When extends "always" | "maybe"> = K extends string | number
  ? [Exclude<Value, Unsent>] extends [never]
    ? never
    : undefined extends Value
      ? When extends "maybe"
        ? K
        : never
      : When extends "always"
        ? K
        : never
  : never;

type JsonObject<T> = {
  -readonly [K in keyof T as Key<K, T[K], "always">]: Json<T[K]>;
} & {
  -readonly [K in keyof T as Key<K, T[K], "maybe">]?: Json<T[K]>;
};

/** One object instead of two joined ones, so it compares and prints as it reads. */
export type Flat<T> = { [K in keyof T]: T[K] };

/**
 * `T` after JSON.stringify and JSON.parse: a Date is a string, what is undefined isn't there (null
 * in a list). `any` stays `any`, so the contract can refuse it.
 */
export type Json<T> = 0 extends 1 & T
  ? T
  : unknown extends T
    ? unknown
    : T extends { toJSON(): infer Sent }
      ? Json<Sent>
      : T extends string | number | boolean | null
        ? T
        : T extends Unsent | bigint
          ? never
          : T extends readonly unknown[]
            ? { -readonly [I in keyof T]: Json<undefined extends T[I] ? T[I] | null : T[I]> }
            : T extends ReadonlyMap<unknown, unknown> | ReadonlySet<unknown>
              ? Record<string, never>
              : Flat<JsonObject<T>>;

/**
 * The `data` the app gets for an action that returns `R`, as respond.ts answers: a result with
 * words in `error` is a 422 instead, and nothing is null.
 */
export type Arrives<R> = [R] extends [never] ? null : EachArrives<R>;

type EachArrives<R> = 0 extends 1 & R
  ? R
  : R extends void | undefined
    ? null
    : "error" extends keyof R
      ? [R["error"]] extends [string]
        ? never
        : Json<{ [K in keyof R]: K extends "error" ? Exclude<R[K], string> : R[K] }>
      : Json<R>;
