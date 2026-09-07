# Delete authorization regression

Run `npm run test:guards` to generate Prisma, compile the API, copy the generated runtime into the build, and test both destructive routes.

The tests inspect the actual Express route middleware and verify that missing, invalid, and non-admin credentials stop before the controller. An ADMIN token passes both guards. No controller or database mutation is invoked. Test signing keys and a nonfunctional local database URL are scoped to the test process.
