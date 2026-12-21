import com.cloudbees.plugins.credentials.CredentialsScope
import com.cloudbees.plugins.credentials.SystemCredentialsProvider
import com.cloudbees.plugins.credentials.domains.Domain
import hudson.security.FullControlOnceLoggedInAuthorizationStrategy
import hudson.security.HudsonPrivateSecurityRealm
import hudson.util.Secret
import jenkins.model.Jenkins
import org.jenkinsci.plugins.plaincredentials.impl.StringCredentialsImpl
import org.jenkinsci.plugins.workflow.job.WorkflowJob
import org.jenkinsci.plugins.workflow.cps.CpsScmFlowDefinition
import hudson.plugins.git.GitSCM
import hudson.plugins.git.UserRemoteConfig
import hudson.plugins.git.BranchSpec
import hudson.triggers.SCMTrigger

def instance = Jenkins.get()

def adminId = (System.getenv("JENKINS_ADMIN_ID") ?: "admin").trim()
def adminPassword = System.getenv("JENKINS_ADMIN_PASSWORD")
if (!(instance.getSecurityRealm() instanceof HudsonPrivateSecurityRealm)) {
  if (!adminPassword) {
    throw new IllegalStateException("JENKINS_ADMIN_PASSWORD must be set for the local Jenkins setup")
  }

  def realm = new HudsonPrivateSecurityRealm(false)
  realm.createAccount(adminId, adminPassword)
  instance.setSecurityRealm(realm)

  def strategy = new FullControlOnceLoggedInAuthorizationStrategy()
  strategy.setAllowAnonymousRead(false)
  instance.setAuthorizationStrategy(strategy)
  instance.save()
  println("QueueDesk Jenkins: local admin account configured for ${adminId}")
}

def credentialsStore = SystemCredentialsProvider.getInstance().getStore()
def databaseCredentialId = "queuedesk-database-url"
def existingCredential = credentialsStore.getCredentials(Domain.global()).find { it.id == databaseCredentialId }
if (existingCredential == null) {
  def databaseUrl = System.getenv("JENKINS_DATABASE_URL")
  if (!databaseUrl) {
    throw new IllegalStateException("JENKINS_DATABASE_URL must be set for the local Jenkins setup")
  }

  credentialsStore.addCredentials(
    Domain.global(),
    new StringCredentialsImpl(
      CredentialsScope.GLOBAL,
      databaseCredentialId,
      "QueueDesk PostgreSQL URL used by the Jenkins test stage",
      Secret.fromString(databaseUrl)
    )
  )
  SystemCredentialsProvider.getInstance().save()
  println("QueueDesk Jenkins: credential ${databaseCredentialId} stored in Jenkins Credentials")
}

def jobName = (System.getenv("JENKINS_JOB_NAME") ?: "queuedesk-ci").trim()
if (instance.getItem(jobName) == null) {
  def repoUrl = (System.getenv("JENKINS_REPO_URL") ?: "/workspace/queuedesk").trim()
  def branch = (System.getenv("JENKINS_BRANCH") ?: "main").trim()
  def pollSchedule = (System.getenv("JENKINS_POLL_SCHEDULE") ?: "* * * * *").trim()

  def job = instance.createProject(WorkflowJob.class, jobName)
  def scm = new GitSCM(
    [new UserRemoteConfig(repoUrl, null, null, null)],
    [new BranchSpec(branch)],
    false,
    [],
    null,
    null,
    []
  )
  def definition = new CpsScmFlowDefinition(scm, "Jenkinsfile")
  definition.setLightweight(true)
  job.setDefinition(definition)
  job.addTrigger(new SCMTrigger(pollSchedule))
  job.save()
  println("QueueDesk Jenkins: Pipeline job ${jobName} created programmatically for ${repoUrl} branch ${branch}")
} else {
  println("QueueDesk Jenkins: Pipeline job ${jobName} already exists; leaving it unchanged")
}
