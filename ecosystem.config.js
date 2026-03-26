module.exports = {
  apps : [{
    name   : "vendroom-app",
    script : "./server.js",
    env: {
      "NODE_ENV": "production",
      "PORT": 3002
    }
  }]
}
