import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { createLogger } from '../utils/enhanced-logger';

const logger = createLogger('system', 'DockerSecrets');

/**
 * Read Docker secrets and set environment variables
 * Docker secrets are mounted as files in /run/secrets/ directory
 */
export function readDockerSecrets(): void {
  const secretsDir = '/run/secrets';

  // Check if we're running in a Docker container with secrets
  if (!existsSync(secretsDir)) {
    logger.debug('readDockerSecrets', 'Docker secrets directory not found, skipping');
    return;
  }

  logger.info('readDockerSecrets', 'Reading Docker secrets', { secretsDir });
  try {
    // Read LM Studio remote secrets
    const lmstudioRemotePath = join(secretsDir, 'lmstudio_remote');
    if (existsSync(lmstudioRemotePath)) {
      const content = readFileSync(lmstudioRemotePath, 'utf8');
      const lines = content.split('\n').filter(line => line.trim() && !line.startsWith('#'));

      let host = '';
      let port = '';

      lines.forEach(line => {
        const [key, value] = line.split('=');
        if (key && value) {
          const trimmedKey = key.trim();
          const trimmedValue = value.trim();

          if (trimmedKey === 'REMOTE_LM_STUDIO_HOST') {
            host = trimmedValue;
          } else if (trimmedKey === 'REMOTE_LM_STUDIO_PORT') {
            port = trimmedValue;
          }
        }
      });

      if (host && port) {
        // Set environment variables for LM Studio URLs with /v1 suffix
        const baseUrl = `http://${host}:${port}/v1`;
        const adminUrl = `http://${host}:${port}`;

        process.env.LM_STUDIO_BASE_URL = baseUrl;
        process.env.LM_STUDIO_ADMIN_URL = adminUrl;
        process.env.REMOTE_LM_STUDIO_HOST = host;
        process.env.REMOTE_LM_STUDIO_PORT = port;

        logger.info('readDockerSecrets', 'LM Studio remote configuration loaded', {
          baseUrl,
          adminUrl,
          host,
          port
        });
      } else {
        logger.warn('readDockerSecrets', 'Incomplete LM Studio remote configuration in secrets');
      }
    } else {
      logger.debug('readDockerSecrets', 'LM Studio remote secrets file not found');
    }

    // Read other secrets as needed
    const secretsToRead = [
      'openai_api_key',
      'embedder_api_key',
      'neo4j_user',
      'neo4j_password'
    ];

    secretsToRead.forEach(secretName => {
      const secretPath = join(secretsDir, secretName);
      if (existsSync(secretPath)) {
        try {
          const value = readFileSync(secretPath, 'utf8').trim();
          if (value) {
            // Convert secret name to environment variable name
            const envVarName = secretName.toUpperCase().replace(/-/g, '_');
            process.env[envVarName] = value;
            logger.debug('readDockerSecrets', `Loaded secret: ${envVarName}`);
          }
        } catch (error) {
          logger.warn('readDockerSecrets', `Failed to read secret: ${secretName}`, { error });
        }
      }
    });

    logger.info('readDockerSecrets', 'Docker secrets loading completed');

  } catch (error) {
    logger.error('readDockerSecrets', 'Failed to read Docker secrets', { error });
  }
}

/**
 * Get LM Studio base URL with proper /v1 suffix
 * Ensures the URL is properly formatted for API calls
 */
export function getLMStudioBaseUrl(): string {
  // First check if we have a configured base URL
  if (process.env.REMOTE_LM_STUDIO_BASE_URL) {
    return process.env.REMOTE_LM_STUDIO_BASE_URL;
  }

  // Fallback to constructing from remote config
  if (process.env.REMOTE_LM_STUDIO_HOST && process.env.REMOTE_LM_STUDIO_PORT) {
    return `http://${process.env.REMOTE_LM_STUDIO_HOST}:${process.env.REMOTE_LM_STUDIO_PORT}/v1`;
  }

  // No fallback - require environment variable
  throw new Error('REMOTE_LM_STUDIO_BASE_URL or REMOTE_LM_STUDIO_HOST/REMOTE_LM_STUDIO_PORT environment variables are required');
}

/**
 * Get LM Studio admin URL (without /v1 suffix)
 */
export function getLMStudioAdminUrl(): string {
  // First check if we have a configured admin URL
  if (process.env.LM_STUDIO_ADMIN_URL) {
    return process.env.LM_STUDIO_ADMIN_URL;
  }

  // Fallback to constructing from remote config
  if (process.env.REMOTE_LM_STUDIO_HOST && process.env.REMOTE_LM_STUDIO_PORT) {
    return `http://${process.env.REMOTE_LM_STUDIO_HOST}:${process.env.REMOTE_LM_STUDIO_PORT}`;
  }

  // No fallback - require environment variable
  throw new Error('LM_STUDIO_ADMIN_URL or REMOTE_LM_STUDIO_HOST/REMOTE_LM_STUDIO_PORT environment variables are required');
}