import { connect } from "amqplib";
import { createJobMessage } from "@queuedesk/shared/job-message";
import {
  getRabbitMqSettings,
  JOB_PUBLISH_OPTIONS,
  JOB_QUEUE_OPTIONS,
} from "@queuedesk/shared/rabbitmq";

export async function publishJob(jobId: string): Promise<void> {
  const message = createJobMessage(jobId);
  const settings = getRabbitMqSettings();
  const connection = await connect(settings.url);

  try {
    const channel = await connection.createConfirmChannel();

    try {
      await channel.assertQueue(settings.queue, {
        durable: JOB_QUEUE_OPTIONS.durable,
      });

      await new Promise<void>((resolve, reject) => {
        channel.sendToQueue(
          settings.queue,
          Buffer.from(JSON.stringify(message), "utf8"),
          {
            ...JOB_PUBLISH_OPTIONS,
            messageId: message.jobId,
            appId: "queuedesk-web",
          },
          (error) => {
            if (error) {
              reject(error);
              return;
            }

            resolve();
          },
        );
      });
    } finally {
      try {
        await channel.close();
      } catch (error) {
        console.warn("Failed to close RabbitMQ publisher channel", error);
      }
    }
  } finally {
    try {
      await connection.close();
    } catch (error) {
      console.warn("Failed to close RabbitMQ publisher connection", error);
    }
  }
}
