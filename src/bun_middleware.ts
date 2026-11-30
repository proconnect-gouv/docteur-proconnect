type Handler<Req extends Request> = (req: Req) => Response | Promise<Response>;

export type Middleware = (
  req: Request,
  route: string | undefined,
  next: () => Promise<Response>,
) => Promise<Response>;

export const create_app = ({
  middleware,
  on_error,
}: {
  middleware: Middleware;
  on_error: (error: unknown, req: Request) => Response | Promise<Response>;
}) => {
  const run =
    <Req extends Request>(route: string | undefined, handler: Handler<Req>) =>
    (req: Req) =>
      middleware(req, route, async () => {
        try {
          return await handler(req);
        } catch (error) {
          return on_error(error, req);
        }
      });

  return {
    fallback: (handler: Handler<Request>) => run(undefined, handler),
    route: <Path extends string>(
      path: Path,
      value:
        | Handler<Bun.BunRequest<Path>>
        | {
            GET?: Handler<Bun.BunRequest<Path>>;
            POST?: Handler<Bun.BunRequest<Path>>;
          },
    ) =>
      [
        path,
        typeof value === "function"
          ? run(path, value)
          : {
              ...(value.GET && { GET: run(path, value.GET) }),
              ...(value.POST && { POST: run(path, value.POST) }),
            },
      ] as const,
  };
};
