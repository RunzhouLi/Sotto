const { Queue } = require('bullmq');

const connection = { url: process.env.REDIS_URL };
const queues = ['content-extraction', 'audio-generation', 'speaking-grading'];
Promise.all(queues.map((name) => new Queue(name, { connection }).getWorkers())).then(
  (workers) => process.exit(workers.every((group) => group.length > 0) ? 0 : 1),
  () => process.exit(1)
);
